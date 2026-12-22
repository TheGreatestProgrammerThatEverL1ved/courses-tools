import { reveal, tabToControl } from './disclosures.mjs';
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

const panels = ['functions', 'graphs', 'network', 'controls'];
const retained = { document: true, versions: true, session: true, history: true };
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const snapshot = page => page.evaluate(() => window.__fixture.snapshot());
const near = (actual, expected, tolerance = 1) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≈ ${expected}`);
const separator = (page, name) => page.getByRole('separator', { name, exact: true });
const size = (page, id) => page.locator(`#${id}-panel`).boundingBox();
async function screenshot(page, name) {
  if (!process.env.NNLAB_ARTIFACTS) return;
  const directory = resolve(process.env.NNLAB_ARTIFACTS);
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name), fullPage: true });
}
async function beginDrag(page, handle) {
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  return { x, y };
}
async function noClipping(page) {
  const overflow = await page.locator('.panel-heading, .panel-content').evaluateAll(elements => elements
    .filter(e => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight)
    .map(e => ({ panel: e.closest('.panel').id, width: e.clientWidth, scrollWidth: e.scrollWidth, height: e.clientHeight, scrollHeight: e.scrollHeight })));
  const scroller=page.locator('#functions-panel .panel-content');
  const accessible=await scroller.evaluate(el=>{const before=el.scrollTop;el.scrollTop=el.scrollHeight;const reachable=el.scrollHeight<=el.clientHeight||el.scrollTop>0;el.scrollTop=before;return reachable;});
  assert.equal(accessible,true,'Довгий список доступний через внутрішній scroll');
  assert.deepEqual(await page.evaluate(() => ({
    horizontal: document.documentElement.scrollWidth > innerWidth,
    clipped: [...document.querySelectorAll('.panel-heading, .panel-content')].some(element =>
      element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight && !['auto','scroll'].includes(getComputedStyle(element).overflowY)),
  })), { horizontal: false, clipped: false }, JSON.stringify({ viewport: page.viewportSize(), overflow }));
}

// Окрема production-збірка лише test entry у /tmp, з тим самим App та CSS.
// Звичайний dist не змінюється й не отримує тестовий API.
test('E1.3: production layout і fixture з реальним React/store', { timeout: 90000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-workspace-'));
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
  await build({
    ...config, configFile: false, root: resolve(import.meta.dirname, 'fixture'), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true },
  });
  async function serve(options) {
    const server = await createToolServer(options);
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}`;
  }
  const production = await serve({ tool: 'neural-network-lab' });
  const fixture = await serve({ tool: 'fixture', toolsDirectory: temporary });
  browser = await chromium.launch({
    executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true, timeout: 15000,
  });
  async function open(t, url = fixture) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await observeWorkers(page);
    await page.addInitScript(() => {
      window.__lastPointerId = null;
      document.addEventListener('pointerdown', event => { window.__lastPointerId = event.pointerId; });
      const NativeObserver = window.ResizeObserver;
      window.__observers = 0;
      window.ResizeObserver = class extends NativeObserver {
        targets = new Set();
        observe(target, ...args) {
          if (!this.targets.has(target)) { this.targets.add(target); window.__observers += 1; }
          super.observe(target, ...args);
        }
        unobserve(target) {
          if (this.targets.delete(target)) window.__observers -= 1;
          super.unobserve(target);
        }
        disconnect() {
          window.__observers -= this.targets.size;
          this.targets.clear(); super.disconnect();
        }
      };
      window.__mediaListeners = 0;
      window.__workspaceMedia = 0;
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = query => {
        const media = matchMedia(query);
        const add = media.addEventListener.bind(media), remove = media.removeEventListener.bind(media);
        media.addEventListener = (...args) => { window.__mediaListeners += 1; if (query === '(min-width: 960px)') window.__workspaceMedia += 1; add(...args); };
        media.removeEventListener = (...args) => { window.__mediaListeners -= 1; if (query === '(min-width: 960px)') window.__workspaceMedia -= 1; remove(...args); };
        return media;
      };
    });
    t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
    await page.goto(url);
    await waitForPong(page);
    await settle(page);
    return page;
  }

  await t.test('видимі чотири панелі, 1366×768 / 1920×1080 / 390×844, scroll і фокус', async t => {
    const page = await open(t, production);
    assert.equal(await page.evaluate(() => typeof window.__fixture), 'undefined');
    for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
      await page.setViewportSize(viewport);
      await settle(page);
      const boxes = await Promise.all(panels.map(id => size(page, id)));
      for (const box of boxes) {
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1);
      }
      assert.ok(boxes[1].width > boxes[0].width && boxes[1].width > boxes[2].width);
      assert.ok(boxes[0].x < boxes[1].x && boxes[1].x < boxes[2].x);
      near(boxes[2].x, boxes[3].x);
      assert.ok(boxes[2].y + boxes[2].height < boxes[3].y);
      assert.equal(await page.getByRole('separator').count(), 3);
      await noClipping(page);
      await screenshot(page, `workspace-${viewport.width}x${viewport.height}.png`);
    }
    for (let index = 0; index < 5; index++) await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');await page.keyboard.press('Tab');
    assert.equal(await page.getByRole('combobox', { name: 'Тема', exact: true }).evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('Tab');await page.keyboard.press('Enter');
    for(const target of [page.getByLabel('Назва роботи',{exact:true}),page.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true}),page.getByRole('button',{name:'Імпортувати демонстрацію',exact:true,includeHidden:true}),
      page.locator('summary[aria-label="Локальна бібліотека"]'),page.getByRole('button',{name:'Призупинити все',exact:true}),
      page.locator('.interaction-panel > details > summary'),page.getByRole('button',{name:'Додати вираз',exact:true})]){
      await page.keyboard.press('Tab');assert.equal(await target.evaluate(e=>e===document.activeElement),true);
    }
    const count=await page.locator('button,input,select,math-field,summary').count();
    for(let i=0;i<count;i++){await page.keyboard.press('Tab');if(await page.locator('math-field').evaluate(e=>e===document.activeElement))break;}
    assert.equal(await page.locator('math-field').evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.activeElement?.tagName !== 'MATH-FIELD');
    assert.equal(await page.getByRole('button', { name: 'Математична клавіатура' }).evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('Tab');
    await tabToControl(page,page.getByRole('checkbox',{name:'Показувати графік',exact:true}));
    assert.equal(await page.getByRole('checkbox', { name: 'Показувати графік', exact: true }).evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('.curve-style-controls summary').evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('.point-style-controls summary').evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('.activation-help summary').evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
    await page.keyboard.press('Tab');
    const expand = page.getByRole('button', {name:'Розгорнути панель «Функції»',exact:true});
    assert.equal(await expand.evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
    await page.keyboard.press('Tab');
    const focus = separator(page, 'Функції');
    assert.equal(await focus.evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
    assert.equal(await focus.getAttribute('aria-orientation'), 'vertical');
    assert.equal(await focus.getAttribute('aria-controls'), 'functions-panel');
    await screenshot(page, 'workspace-keyboard-focus.png');
    await page.setViewportSize({ width: 390, height: 844 });
    await settle(page);
    assert.equal(await page.getByRole('separator').count(), 0);
    const boxes = await Promise.all(panels.map(id => size(page, id)));
    for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i].y >= boxes[i - 1].y + boxes[i - 1].height);
    await noClipping(page);
    await screenshot(page, 'workspace-390x844.png');
    // Якщо MathLive мав фокус до переходу на narrow, Escape повертає стандартну прокрутку сторінки.
    if (await page.locator('math-field').evaluate(element => element === document.activeElement)) {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.activeElement?.tagName !== 'MATH-FIELD');
    }
    await page.keyboard.press('Control+End');
    // Native keyboard scroll може тривати довше двох animation frames.
    await page.waitForFunction(() => scrollY > 0 && document.getElementById('controls-panel').getBoundingClientRect().bottom <= innerHeight + 1);
    assert.ok((await size(page, 'controls')).y < 844);
    assert.ok(await page.evaluate(() => scrollY > 0));
  });

  await t.test('mouse drag усіх меж, release за межами розділювача, мінімальні розміри', async t => {
    const page = await open(t);
    for (const [name, id, axis] of [['Функції', 'functions', 'x'], ['Графіки', 'graphs', 'x'], ['Нейромережа', 'network', 'y']]) {
      const handle = separator(page, name);
      const before = await size(page, id);
      const start = await beginDrag(page, handle);
      await page.mouse.move(start.x + (axis === 'x' ? 65 : -70), start.y + (axis === 'y' ? 50 : -70), { steps: 5 });
      await page.mouse.up();
      await settle(page);
      const after = await size(page, id);
      near(axis === 'x' ? after.width - before.width : after.height - before.height, axis === 'x' ? 65 : 50);
      assert.equal(await page.locator('[data-dragging]').count(), 0);
      const stopped = (await snapshot(page)).workspace;
      await page.mouse.move(start.x + 150, start.y + 120);
      await settle(page);
      assert.deepEqual((await snapshot(page)).workspace, stopped);
    }
    const first = separator(page, 'Функції');
    let start = await beginDrag(page, first);
    await page.mouse.move(0, start.y); await page.mouse.up(); await settle(page);
    near((await size(page, 'functions')).width, 200);
    start = await beginDrag(page, first);
    await page.mouse.move(1360, start.y); await page.mouse.up(); await settle(page);
    near((await size(page, 'graphs')).width, 320);
    const second = separator(page, 'Графіки');
    start = await beginDrag(page, second);
    await page.mouse.move(1360, start.y); await page.mouse.up(); await settle(page);
    near((await size(page, 'network')).width, 240);
    const row = separator(page, 'Нейромережа');
    start = await beginDrag(page, row);
    await page.mouse.move(start.x, 0); await page.mouse.up(); await settle(page);
    near((await size(page, 'network')).height, 160);
    start = await beginDrag(page, row);
    await page.mouse.move(start.x, 765); await page.mouse.up(); await settle(page);
    near((await size(page, 'controls')).height, 160);
    await noClipping(page);
    await screenshot(page, 'workspace-resized-limits.png');
    assert.deepEqual(await page.evaluate(() => window.__fixture.retained()), retained);
  });

  await t.test('keyboard: кроки, Home/End, семантика separator й history', async t => {
    const page = await open(t);
    const before = await snapshot(page);
    for (const [name, id, forward, backward, dimension, minimum] of [
      ['Функції', 'functions', 'ArrowRight', 'ArrowLeft', 'width', 200],
      ['Графіки', 'graphs', 'ArrowRight', 'ArrowLeft', 'width', 320],
      ['Нейромережа', 'network', 'ArrowDown', 'ArrowUp', 'height', 160],
    ]) {
      const handle = separator(page, name);
      const initialSize = (await size(page, id))[dimension];
      await handle.press(forward); await settle(page);
      near((await size(page, id))[dimension], initialSize + 10);
      await handle.press(`Shift+${backward}`); await settle(page);
      near((await size(page, id))[dimension], initialSize - 30);
      await handle.press('Home'); await settle(page);
      near((await size(page, id))[dimension], minimum);
      assert.equal(await handle.getAttribute('aria-valuenow'), await handle.getAttribute('aria-valuemin'));
      const atMinimum = (await snapshot(page)).workspace;
      await handle.press(backward);
      assert.deepEqual((await snapshot(page)).workspace, atMinimum);
      await handle.press('End'); await settle(page);
      assert.equal(await handle.getAttribute('aria-valuenow'), await handle.getAttribute('aria-valuemax'));
      await page.evaluate(layout => window.__fixture.store.setWorkspaceLayout(layout), before.workspace);
      await settle(page);
    }
    assert.deepEqual(await page.evaluate(() => window.__fixture.retained()), retained);
    await separator(page, 'Функції').press('ArrowRight');
    const changed = await snapshot(page);
    await page.evaluate(() => window.__fixture.store.redo());
    assert.equal((await snapshot(page)).document.entities[0].value, 9);
    assert.deepEqual((await snapshot(page)).workspace, changed.workspace);
    await page.evaluate(() => window.__fixture.store.undo());
    assert.deepEqual((await snapshot(page)).document, before.document);
    assert.deepEqual((await snapshot(page)).workspace, changed.workspace);
  });

  await t.test('Escape, реальний touch pointercancel, lost capture і resize під час жесту', async t => {
    const page = await open(t);
    const initial = (await snapshot(page)).workspace;
    const handle = separator(page, 'Функції');
    for (const end of ['escape', 'lost-capture', 'viewport']) {
      const start = await beginDrag(page, handle);
      await page.mouse.move(start.x + 60, start.y); await settle(page);
      assert.notDeepEqual((await snapshot(page)).workspace, initial);
      if (end === 'escape') await page.keyboard.press('Escape');
      if (end === 'lost-capture') {
        await handle.evaluate(element => element.releasePointerCapture(window.__lastPointerId));
        await page.mouse.move(start.x + 65, start.y);
      }
      if (end === 'viewport') await page.setViewportSize({ width: 390, height: 844 });
      await settle(page);
      await page.mouse.up();
      assert.deepEqual((await snapshot(page)).workspace, initial);
      assert.equal(await page.locator('[data-dragging]').count(), 0);
      await page.setViewportSize({ width: 1366, height: 768 }); await settle(page);
    }
    const cdp = await page.context().newCDPSession(page);
    const box = await handle.boundingBox();
    const point = { x: box.x + box.width / 2, y: box.y + 80 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x + 70 }] });
    await settle(page);
    assert.notDeepEqual((await snapshot(page)).workspace, initial);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await settle(page);
    assert.deepEqual((await snapshot(page)).workspace, initial);
    assert.equal(await page.locator('[data-dragging]').count(), 0);
    await cdp.detach();
    assert.deepEqual(await page.evaluate(() => window.__fixture.retained()), retained);
  });

  await t.test('desktop → constrained → narrow → desktop зберігає бажані пропорції й стан; unmount cleanup', async t => {
    const page = await open(t);
    await separator(page, 'Функції').press('Home');
    await separator(page, 'Нейромережа').press('Shift+ArrowDown');
    const before = await snapshot(page);
    const widths = await Promise.all(panels.map(id => size(page, id)));
    await page.evaluate(() => { window.__panels = [...document.querySelectorAll('.panel')]; });
    for (const viewport of [{ width: 960, height: 520 }, { width: 390, height: 844 }, { width: 1366, height: 768 }]) {
      await page.setViewportSize(viewport); await settle(page);
      assert.deepEqual((await snapshot(page)).workspace, before.workspace);
      assert.deepEqual(await page.evaluate(() => window.__fixture.retained()), retained);
      assert.equal(await page.evaluate(() => window.__panels.every((element, index) => element === document.querySelectorAll('.panel')[index])), true);
      await noClipping(page);
    }
    const restored = await Promise.all(panels.map(id => size(page, id)));
    for (let i = 0; i < widths.length; i++) { near(restored[i].width, widths[i].width); near(restored[i].height, widths[i].height); }
    await page.setViewportSize({ width: 960, height: 360 }); await settle(page);
    await noClipping(page);
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight));
    await page.setViewportSize({ width: 1366, height: 768 }); await settle(page);
    const mountedMedia = await page.evaluate(() => window.__workspaceMedia);
    const mountedObservers = await page.evaluate(() => window.__observers);
    for (let cycle = 0; cycle < 3; cycle++) {
      // P7 adds one store-scoped playback subscriber; unmount still drains all.
      assert.deepEqual(await page.evaluate(() => [window.__fixture.subscriptions(), window.__observers, window.__workspaceMedia]), [9, mountedObservers, mountedMedia]);
      const start = await beginDrag(page, separator(page, 'Функції'));
      await page.mouse.move(start.x + 30, start.y); await settle(page);
      const worker = page.workers()[0];
      const closed = new Promise(resolve => worker.once('close', resolve));
      await page.evaluate(() => window.__fixture.unmount());
      await closed;
      await page.mouse.up();
      await settle(page);
      assert.deepEqual((await snapshot(page)).workspace, before.workspace);
      assert.deepEqual(await page.evaluate(() => [window.__fixture.subscriptions(), window.__observers, window.__workspaceMedia]), [0, 0, 0]);
      assert.equal(page.workers().length, 0);
      assert.equal(await page.evaluate(() => window.__workerTraffic.every(record => record.terminated)), true);
      const notifications = await page.evaluate(() => window.__fixture.notifications());
      await page.mouse.move(start.x + 90, start.y);
      await settle(page);
      assert.equal(await page.evaluate(() => window.__fixture.notifications()), notifications);
      await page.evaluate(() => window.__fixture.mount());
      await waitForPong(page); await settle(page);
    }
    assert.deepEqual(await page.evaluate(() => window.__fixture.retained()), retained);
  });

  await t.test('E1.4: тема зберігає весь snapshot, DOM-панелі, Worker, redo та активну математичну транзакцію', async t => {
    const page = await open(t);
    const theme = page.getByRole('combobox', { name: 'Тема', exact: true,includeHidden:true });
    await separator(page, 'Функції').press('ArrowRight');
    await separator(page, 'Нейромережа').press('Shift+ArrowDown');
    const before = await snapshot(page);
    assert.equal(before.session.numericDraft.text, '1e-');
    assert.equal(before.session.selectedEntityId, before.document.entities[0].id);
    assert.equal(before.history.redoDepth, 1);
    const worker = page.workers()[0];
    const traffic = await page.evaluate(() => window.__workerTraffic);
    async function toggleWithoutChanges() {
      await page.evaluate(() => window.__fixture.checkpoint());
      const notifications = await page.evaluate(() => window.__fixture.notifications());
      for (const preference of ['dark', 'light', 'system']) {
        await reveal(theme);await theme.selectOption(preference);
        for (const colorScheme of ['dark', 'light']) {
          await page.emulateMedia({ colorScheme }); await settle(page);
          assert.equal(await page.evaluate(() => window.__fixture.unchanged()), true);
          assert.equal(await page.evaluate(() => window.__fixture.notifications()), notifications);
          assert.deepEqual(await page.evaluate(() => window.__workerTraffic), traffic);
          assert.equal(page.workers()[0], worker);
        }
      }
    }
    await toggleWithoutChanges();
    assert.deepEqual(await snapshot(page), before);
    await page.evaluate(() => window.__fixture.store.redo());
    assert.equal((await snapshot(page)).document.entities[0].value, 9);
    await toggleWithoutChanges();
    await page.evaluate(() => window.__fixture.store.undo());
    assert.deepEqual((await snapshot(page)).document, before.document);
    assert.deepEqual((await snapshot(page)).workspace, before.workspace);

    // Незавершений жест має і зміну параметра, і окрему незавершену чернетку.
    await page.evaluate(() => {
      const store = window.__fixture.store;
      const id = store.getSnapshot().document.entities[0].id;
      store.setNumericDraft(id, '1e-');
      store.beginTransaction();
      store.updateTransaction({ type: 'set-values', values: [{ id, value: 4 }] });
      store.setNumericDraft(id, '2e-');
    });
    assert.equal((await snapshot(page)).history.transactionActive, true);
    await toggleWithoutChanges();
    await page.evaluate(() => window.__fixture.store.cancelTransaction());
    assert.equal((await snapshot(page)).session.numericDraft.text, '1e-');
    assert.deepEqual((await snapshot(page)).document, before.document);
    assert.equal((await snapshot(page)).history.redoDepth, 1);

    await page.evaluate(() => {
      const store = window.__fixture.store;
      const id = store.getSnapshot().document.entities[0].id;
      store.beginTransaction();
      store.updateTransaction({ type: 'set-values', values: [{ id, value: 6 }] });
    });
    await toggleWithoutChanges();
    await page.evaluate(() => window.__fixture.store.commitTransaction());
    await page.evaluate(() => window.__fixture.store.undo());
    assert.deepEqual((await snapshot(page)).document, before.document);
    await page.evaluate(() => window.__fixture.store.redo());
    assert.equal((await snapshot(page)).document.entities[0].value, 6);
    assert.deepEqual((await snapshot(page)).workspace, before.workspace);

    // У теми немає JS-підписок: системні зміни обробляє CSS.
    await theme.selectOption('dark');
    const mountedMedia = await page.evaluate(() => window.__workspaceMedia);
    for (let cycle = 0; cycle < 3; cycle++) {
      await page.evaluate(() => window.__fixture.unmount());
      assert.equal(await page.evaluate(() => window.__workspaceMedia), mountedMedia - 1);
      await page.emulateMedia({ colorScheme: cycle % 2 ? 'dark' : 'light' });
      await page.evaluate(() => window.__fixture.mount());
      await waitForPong(page); await settle(page);
      assert.equal(await theme.inputValue(), 'dark');
      assert.equal(await page.evaluate(() => window.__workspaceMedia), mountedMedia);
    }
  });
});
