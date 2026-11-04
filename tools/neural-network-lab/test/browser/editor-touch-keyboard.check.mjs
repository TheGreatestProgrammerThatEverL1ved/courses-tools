import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { createPlotHarness, currentPlot } from './plot-helpers.mjs';

const field = page => page.locator('math-field');
const toggle = page => page.getByRole('button', { name: 'Математична клавіатура', exact: true });
const internalToggle = page => field(page).locator('[part="virtual-keyboard-toggle"]');
const keyboard = (page, visible) => page.waitForFunction(visible => {
  const keyboard = window.mathVirtualKeyboard, r = keyboard.boundingRect;
  return keyboard.visible === visible && (!visible || r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 1);
}, visible);
const source = page => page.evaluate(() => window.__plot.store.getSnapshot().document.items.find(i => i.kind === 'math').source);

test('E2.2 touchscreen: життєвий цикл MathLive-клавіатури', { timeout: 90000 }, async t => {
  const { open, artifacts } = await createPlotHarness(t, 'editor-touch-keyboard');
  async function touch(t, viewport) {
    const page = await open(t, undefined, false, { hasTouch: true, viewport });
    page.setDefaultTimeout(5000);
    return page;
  }

  await t.test('touch tap формули автоматично відкриває клавіатуру', async t => {
    const page = await touch(t, { width: 412, height: 844 });
    await field(page).tap();
    await keyboard(page, true);
    assert.equal(await field(page).evaluate(el => el.hasFocus()), true);
    for (const theme of ['light', 'dark']) {
      await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
      await field(page).tap(); await keyboard(page, true);
      await page.screenshot({ path: join(artifacts, `touch-keyboard-${theme}.png`) });
    }
  });

  await t.test('outside tap закриває вручну відкриту клавіатуру та виконує control', async t => {
    // Wide touchscreen: device support is independent of responsive breakpoints.
    const page = await touch(t, { width: 1366, height: 900 });
    await toggle(page).tap();
    await keyboard(page, true);
    await page.locator('.plot-lock').tap();
    assert.equal(await page.locator('.plot-lock').getAttribute('aria-pressed'), 'true');
    await keyboard(page, false);
    assert.equal(await field(page).evaluate(el => el.hasFocus()), false);
  });

  await t.test('touch event відкриває клавіатуру також із fine primary pointer', async t => {
    const page = await open(t);
    assert.equal(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), false);
    await field(page).evaluate(el => el.addEventListener('pointerdown', e => { window.__editorPointerType = e.pointerType; }));
    const box = await field(page).boundingBox(), cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 20, y: box.y + 20, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.equal(await page.evaluate(() => window.__editorPointerType), 'touch');
    await keyboard(page, true);
    await page.locator('.ML__keyboard .MLK__keycap[aria-label="7"]').first().click();
    await page.waitForFunction(() => window.__plot.store.getSnapshot().document.items.find(i => i.kind === 'math').source === '7');
  });

  await t.test('outside plot tap закриває клавіатуру; наступний pan зберігає gesture/history', async t => {
    const page = await touch(t, { width: 1366, height: 900 });
    await page.evaluate(() => window.__plot.store.setExpressionSource('x'));
    await currentPlot(page, 'curve');
    await field(page).tap(); await keyboard(page, true);
    const board = page.locator('.plot-board');
    const box = await board.boundingBox(), x = box.x + box.width / 2, y = box.y + 40;
    await page.touchscreen.tap(x, y); await keyboard(page, false);
    assert.equal(await field(page).evaluate(el => el.hasFocus()), false);
    const before = await page.evaluate(() => window.__plot.store.getSnapshot());
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 40, y: y + 20, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(depth => window.__plot.store.getSnapshot().history.undoDepth === depth + 1, before.history.undoDepth);
    const after = await page.evaluate(() => window.__plot.store.getSnapshot());
    assert.equal(after.history.transactionActive, false);
    const v = before.document.viewport, dx = -40 / box.width * (v.xMax - v.xMin), dy = 20 / box.height * (v.yMax - v.yMin);
    for (const [key, expected] of Object.entries({ xMin: v.xMin + dx, xMax: v.xMax + dx, yMin: v.yMin + dy, yMax: v.yMax + dy })) {
      assert.ok(Math.abs(after.document.viewport[key] - expected) < 1e-10);
    }
  });

  await t.test('keycap зберігає введення; обидва toggles закривають без відкладеного reopening', async t => {
    const page = await touch(t, { width: 412, height: 844 });
    await page.clock.install();
    for (const control of [toggle(page), internalToggle(page)]) {
      await field(page).tap(); await keyboard(page, true);
      const before = await source(page);
      await page.locator('.ML__keyboard .MLK__keycap[aria-label="7"]').first().tap();
      await page.waitForFunction(before => window.__plot.store.getSnapshot().document.items.find(i => i.kind === 'math').source !== before, before);
      assert.equal(await source(page), await field(page).evaluate(el => el.value));
      assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), true);
      await page.evaluate(() => {
        window.__keyboardTransitions = [];
        window.mathVirtualKeyboard.addEventListener('virtual-keyboard-toggle', () => window.__keyboardTransitions.push(window.mathVirtualKeyboard.visible));
      });
      await control.tap(); await keyboard(page, false);
      // Drain the pinned library's 60 ms focus and 300 ms keyboard timers,
      // including timers they schedule. No wall-clock sleep or production delay.
      await page.clock.runFor(1000);
      assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), false);
      assert.ok((await page.evaluate(() => window.__keyboardTransitions)).every(visible => !visible));
      assert.equal(await field(page).evaluate(el => el.hasFocus()), true);
      await field(page).tap(); await keyboard(page, true); // fresh tap while still focused
      await page.locator('.calculator-help > summary').tap();
      await keyboard(page, false);
      await page.clock.runFor(1000);
      assert.equal(await field(page).evaluate(el => el.hasFocus()), false);
    }
  });

  await t.test('обидва toggles відкривають після outside; повторний tap, Enter та Escape', async t => {
    const page = await touch(t, { width: 412, height: 844 });
    await page.clock.install();
    for (const internal of [true, false]) {
      if (internal) {
        // 0.110.0 deliberately gives the unfocused coarse-pointer container
        // pointer-events:none. A real tap at its icon first focuses the host.
        const box = await internalToggle(page).boundingBox();
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      } else await toggle(page).tap();
      await keyboard(page, true);
      await page.keyboard.press('Enter');
      assert.equal(await field(page).evaluate(el => el.hasFocus()), true);
      assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), true);
      await page.locator('.calculator-help > summary').tap(); await keyboard(page, false);
      await page.clock.runFor(1000);
      assert.equal(await field(page).evaluate(el => el.hasFocus()), false);
    }
    await field(page).tap(); await keyboard(page, true);
    await page.keyboard.press('Escape'); await keyboard(page, false);
    await page.clock.runFor(1000);
    assert.equal(await field(page).evaluate(el => el === document.activeElement || el.hasFocus()), false);
  });

  await t.test('desktop narrow: звичайне введення, ручне закриття, Tab/Shift+Tab та source sync', async t => {
    const page = await open(t, undefined, false, { viewport: { width: 412, height: 844 } });
    await page.clock.install();
    await field(page).focus(); await page.keyboard.type('x+1');
    await page.clock.runFor(1000);
    assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), false);
    await toggle(page).click(); await keyboard(page, true);
    await toggle(page).click(); await keyboard(page, false);
    await page.clock.runFor(1000);
    await page.keyboard.type('+2');
    assert.match(await source(page), /\+2$/);
    await page.keyboard.press('Enter');
    assert.equal(await field(page).evaluate(el => el.hasFocus()), true);
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.activeElement?.className === 'keypad-toggle');
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
    await page.keyboard.press('Shift+Tab');
    await page.waitForFunction(() => document.activeElement?.matches('[aria-label="Показувати рядок 1 на графіку"]'));
    await page.clock.runFor(1000);
    assert.equal(await page.evaluate(() => document.activeElement?.matches('[aria-label="Показувати рядок 1 на графіку"]')), true);
    await page.evaluate(() => window.__plot.store.setExpressionSource('x^2'));
    await page.waitForFunction(() => document.querySelector('math-field').value === 'x^2');
  });

  await t.test('touch: Tab/Shift+Tab виходять без повернення фокуса чи клавіатури', async t => {
    const page = await touch(t, { width: 412, height: 844 });
    await page.clock.install();
    await field(page).tap(); await keyboard(page, true);
    await page.keyboard.press('Tab'); await page.clock.runFor(1000);
    assert.equal(await toggle(page).evaluate(el => el === document.activeElement), true);
    assert.equal(await field(page).evaluate(el => el.hasFocus()), false);
    assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), false);
    await page.keyboard.press('Shift+Tab'); await page.clock.runFor(1000);
    await keyboard(page, true);
    assert.equal(await field(page).evaluate(el => el === document.activeElement && el.hasFocus()), true);
    await page.keyboard.press('Shift+Tab'); await page.clock.runFor(1000);
    assert.equal(await page.evaluate(() => document.activeElement?.matches('[aria-label="Показувати рядок 1 на графіку"]')), true);
    assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), false);
  });

  await t.test('unmount/remount прибирає клавіатуру й pending focus; новий editor працює', async t => {
    const page = await touch(t, { width: 1366, height: 900 });
    await page.clock.install();
    await field(page).tap(); await keyboard(page, true);
    await page.keyboard.type('x+7');
    const saved = await source(page);
    for (const pending of [false, true]) {
      if (pending) {
        await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
        const box = await field(page).boundingBox();
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      }
      await page.evaluate(() => window.__plot.unmount());
      assert.equal(await page.locator('math-field').count(), 0);
      await page.clock.runFor(1000);
      assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), false);
      await page.evaluate(() => window.__plot.mount()); await field(page).waitFor();
      assert.equal(await source(page), saved);
      assert.equal(await field(page).evaluate(el => el.value), saved);
      await field(page).tap(); await page.clock.runFor(1000); await keyboard(page, true);
      await page.locator('.plot-lock').tap(); await page.clock.runFor(1000); await keyboard(page, false);
      await page.clock.runFor(1000);
      assert.equal(await field(page).evaluate(el => el.hasFocus()), false);
    }
  });

  await t.test('швидкий outside control до відкладеного MathLive focus не втрачає фокус', async t => {
    const page = await touch(t, { width: 1366, height: 900 });
    await page.clock.install();
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
    async function tapNow(locator) {
      const b = await locator.boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    }
    await tapNow(field(page));
    await tapNow(page.locator('.plot-lock'));
    assert.equal(await page.locator('.plot-lock').getAttribute('aria-pressed'), 'true');
    await page.clock.runFor(1000);
    assert.equal(await page.locator('.plot-lock').evaluate(el => el === document.activeElement), true);
    assert.equal(await field(page).evaluate(el => el.hasFocus()), false);
    assert.equal(await page.evaluate(() => window.mathVirtualKeyboard.visible), false);
  });
});
