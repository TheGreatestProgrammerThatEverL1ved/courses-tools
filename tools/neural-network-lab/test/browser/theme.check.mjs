import { reveal } from './disclosures.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createToolServer } from '../../../../server.mjs';
import { themeStorageKey } from '../../src/ui/theme.ts';
import { observeWorkers, waitForPong } from './worker-observer.mjs';

const background = { light: 'rgb(237, 241, 242)', dark: 'rgb(23, 28, 32)' };
const control = page => page.getByRole('combobox', { name: 'Тема', exact: true, includeHidden: true });
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function expectTheme(page, theme) {
  await page.waitForFunction(color => getComputedStyle(document.documentElement).backgroundColor === color, background[theme]);
}
async function artifact(page, name) {
  if (!process.env.NNLAB_ARTIFACTS) return;
  await mkdir(resolve(process.env.NNLAB_ARTIFACTS), { recursive: true });
  await page.screenshot({ path: resolve(process.env.NNLAB_ARTIFACTS, name), fullPage: true });
}
async function noClipping(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth
    || [...document.querySelectorAll('.app-header, .panel-heading, .panel-content, .readiness-error')]
      .some(element => element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight && !['auto','scroll','visible'].includes(getComputedStyle(element).overflowY))), false,JSON.stringify(await page.locator('.app-header,.panel-content').evaluateAll(els=>els.map(el=>({class:el.className,w:[el.scrollWidth,el.clientWidth],h:[el.scrollHeight,el.clientHeight],overflow:getComputedStyle(el).overflowY})))));
}
function contrast(a, b) {
  const luminance = color => {
    const rgb = color.match(/[\d.]+/g).map(Number);
    assert.equal(rgb.length, 3, `Очікуваний непрозорий rgb, отримано ${color}`);
    return rgb.map(c => c / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  };
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}
async function colors(locator, pseudo = null) {
  return locator.evaluate((element, pseudo) => {
    const style = getComputedStyle(element, pseudo);
    return { color: style.color, background: style.backgroundColor, border: style.borderTopColor,
      outline: style.outlineColor, outlineWidth: parseFloat(style.outlineWidth), outlineStyle: style.outlineStyle };
  }, pseudo);
}
async function visibleFocus(locator) {
  assert.equal(await locator.evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true,
    JSON.stringify(await locator.page().evaluate(() => ({ active: document.activeElement?.outerHTML.slice(0, 180), shadow: document.activeElement?.shadowRoot?.activeElement?.outerHTML.slice(0, 180) }))));
  const style = await colors(locator);
  assert.ok(style.outlineWidth >= 2 && style.outlineStyle !== 'none');
  return style;
}

test('E1.4: теми на production build', { timeout: 90000 }, async t => {
  const server = await createToolServer({ tool: 'neural-network-lab' });
  let browser;
  t.after(async () => {
    try { await browser?.close(); }
    finally {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true });
  async function pageFor(t, colorScheme = 'light') {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, colorScheme });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
    await observeWorkers(page);
    return page;
  }

  await t.test('system за замовчуванням, live system, клавіатурний вибір, явний пріоритет і reload', async t => {
    const page = await pageFor(t);
    await page.goto(origin); await waitForPong(page);
    assert.equal(await control(page).inputValue(), 'system');
    await expectTheme(page, 'light');
    await page.emulateMedia({ colorScheme: 'dark' }); await expectTheme(page, 'dark');
    await page.emulateMedia({ colorScheme: 'light' }); await expectTheme(page, 'light');
    const settings=page.locator('.header-menu > summary').first();
    await settings.focus();await settings.press('Enter');await settings.press('Tab');
    await visibleFocus(control(page));
    for (const [key, theme, opposite] of [['End', 'dark', 'light'], ['Home', 'system', 'dark'], ['ArrowDown', 'light', 'dark']]) {
      const worker = page.workers()[0];
      const traffic = await page.evaluate(() => window.__workerTraffic);
      await reveal(control(page));await control(page).focus();await control(page).press(key);
      assert.equal(await control(page).inputValue(), theme);
      await page.emulateMedia({ colorScheme: opposite });
      await expectTheme(page, theme === 'system' ? opposite : theme);
      await settle(page);
      assert.equal(page.workers()[0], worker);
      assert.deepEqual(await page.evaluate(() => window.__workerTraffic), traffic);
      assert.equal(await page.evaluate(key => localStorage.getItem(key), themeStorageKey), theme);
      await page.reload(); await waitForPong(page);
      assert.equal(await control(page).inputValue(), theme);
      await expectTheme(page, theme === 'system' ? opposite : theme);
    }
    await reveal(control(page));await control(page).selectOption('system');
    await expectTheme(page, 'dark');
    await page.emulateMedia({ colorScheme: 'light' }); await expectTheme(page, 'light');
    await page.reload(); await waitForPong(page);
    assert.equal(await control(page).inputValue(), 'system');
    await expectTheme(page, 'light');
  });

  await t.test('збережена тема до першого кадру з CSS, поки React bundle заблокований', async t => {
    for (const [stored, system, expected] of [['dark', 'light', 'dark'], ['light', 'dark', 'light'], ['system', 'dark', 'dark']]) {
      const page = await pageFor(t, system);
      await page.addInitScript(({ key, stored }) => localStorage.setItem(key, stored), { key: themeStorageKey, stored });
      // Реальна мережа CSS лишається доступною. Entry JS утримується до перевірки
      // фону та кадру, тому React не може приховати пізню ініціалізацію теми.
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      t.after(() => release());
      await page.route('**/assets/index-*.js', async route => { await gate; await route.continue(); });
      await page.addInitScript(() => {
        window.__styledFrames = [];
        const sample = () => {
          if ([...document.styleSheets].some(sheet => sheet.href)) {
            window.__styledFrames.push(getComputedStyle(document.documentElement).backgroundColor);
          }
          if (!document.querySelector('h1')) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await page.goto(origin, { waitUntil: 'commit' });
      await page.waitForFunction(() => window.__styledFrames.length >= 3);
      assert.equal(await page.locator('h1').count(), 0);
      assert.deepEqual([...new Set(await page.evaluate(() => window.__styledFrames))], [background[expected]]);
      await artifact(page, `theme-before-react-${stored}.png`);
      release();
      await waitForPong(page);
      assert.equal(await control(page).inputValue(), stored);
      await expectTheme(page, expected);
      await page.close();
    }
  });

  await t.test('некоректне збережене значення повертає system і допускає новий вибір', async t => {
    const page = await pageFor(t, 'dark');
    await page.goto(origin); await waitForPong(page);
    for (const value of ['DARK', '{"theme":"light"}', '']) {
      await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: themeStorageKey, value });
      await page.reload(); await waitForPong(page);
      assert.equal(await control(page).inputValue(), 'system');
      await expectTheme(page, 'dark');
      await page.emulateMedia({ colorScheme: 'light' }); await expectTheme(page, 'light');
      await reveal(control(page));await control(page).selectOption('dark'); await expectTheme(page, 'dark');
      await page.emulateMedia({ colorScheme: 'dark' });
      assert.equal(await page.evaluate(key => localStorage.getItem(key), themeStorageKey), 'dark');
    }
  });

  for (const failure of ['getter', 'read', 'write']) {
    await t.test(`storage ${failure} відхилено: запуск і перемикання працюють`, async t => {
      const page = await pageFor(t, 'dark');
      await page.addInitScript(({ failure, key }) => {
        const fail = () => { throw new DOMException('Storage blocked by test', 'SecurityError'); };
        if (failure === 'getter') Object.defineProperty(window, 'localStorage', { get: fail });
        if (failure === 'read') Storage.prototype.getItem = fail;
        if (failure === 'write') {
          localStorage.setItem(key, 'dark');
          Storage.prototype.setItem = () => { throw new DOMException('Quota exceeded by test', 'QuotaExceededError'); };
        }
      }, { failure, key: themeStorageKey });
      await page.goto(origin); await waitForPong(page);
      assert.equal(await control(page).inputValue(), failure === 'write' ? 'dark' : 'system');
      await expectTheme(page, 'dark');
      await reveal(control(page));await control(page).selectOption('light'); await expectTheme(page, 'light');
      await page.emulateMedia({ colorScheme: 'light' });
      await page.emulateMedia({ colorScheme: 'dark' }); await expectTheme(page, 'light');
      await reveal(control(page));await control(page).selectOption('system'); await expectTheme(page, 'dark');
      await page.emulateMedia({ colorScheme: 'light' }); await expectTheme(page, 'light');
      await page.reload(); await waitForPong(page);
      assert.equal(await control(page).inputValue(), failure === 'write' ? 'dark' : 'system');
      await expectTheme(page, failure === 'write' ? 'dark' : 'light');
    });
  }

  await t.test('дві теми: desktop/narrow, resize, Worker error/retry, фокус і контраст', async t => {
    const measurements = [];
    function check(theme, name, a, b, minimum) {
      const ratio = contrast(a, b);
      measurements.push({ theme, name, foreground: a, background: b, ratio: +ratio.toFixed(3), minimum });
      assert.ok(ratio >= minimum, `${theme}: ${name}: ${ratio.toFixed(2)} < ${minimum}`);
    }
    for (const theme of ['light', 'dark']) {
      const page = await pageFor(t);
      await page.goto(origin); await waitForPong(page);
      await reveal(control(page));await control(page).selectOption(theme); await expectTheme(page, theme);
      await page.mouse.move(0, 0);
      const root = await colors(page.locator('html'));
      const surface = await colors(page.locator('.app-header'));
      check(theme, 'основний текст', surface.color, surface.background, 4.5);
      check(theme, 'бренд', (await colors(page.locator('.app-header h1'))).color, surface.background, 4.5);
      for (const panel of await page.locator('.panel').all()) {
        const panelColor = await colors(panel);
        const label = await panel.getAttribute('id');
        check(theme, `${label}: заголовок`, (await colors(panel.locator('h2'))).color, panelColor.background, 4.5);
        const content = panel.locator(label === 'functions-panel' ? '.calculator-help > summary[aria-label="Введення й керування"]'
          : label === 'graphs-panel' ? '.plot-notice [role="status"]' : label === 'controls-panel' ? '.network-controls > .control-section > summary' : '.empty-state');
        check(theme, `${label}: вміст`, (await colors(content)).color, panelColor.background, 4.5);
      }
      const select = await colors(control(page));
      check(theme, 'select текст', select.color, select.background, 4.5);
      check(theme, 'select межа', select.border, surface.background, 3);
      await control(page).focus();await page.keyboard.press('Tab');await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Enter');await page.keyboard.press('Tab');
      await page.waitForFunction(() => document.activeElement?.tagName === 'SELECT');
      const selectFocus = await visibleFocus(control(page));
      check(theme, 'select фокус', selectFocus.outline, surface.background, 3);
      await artifact(page, `theme-${theme}-select-focus.png`);
      const visibility = page.getByRole('checkbox', { name: 'Показувати графік', exact: true, includeHidden:true });
      await reveal(visibility);
      const count=await page.locator('a,button,input,select,textarea,math-field,summary,[tabindex]').count();
      for(let i=0;i<count;i++){
        await page.keyboard.press('Tab');
        if(await page.evaluate(()=>document.activeElement?.tagName==='MATH-FIELD'))await page.keyboard.press('Tab');
        if(await visibility.evaluate(element=>element===document.activeElement))break;
      }
      assert.equal(await visibility.evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
      const visibilityFocus = await visibleFocus(visibility);
      check(theme, 'видимість фокус', visibilityFocus.outline, surface.background, 3);
      check(theme, 'видимість текст', (await colors(page.locator('.expression-visibility-controls label'))).color, surface.background, 4.5);
      check(theme, 'видимість пояснення', (await colors(page.locator('#expression-visibility-help'))).color, surface.background, 4.5);
      await page.keyboard.press('Tab');
      assert.equal(await page.locator('.curve-style-controls summary').evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
      await visibleFocus(page.locator('.curve-style-controls summary'));
      await page.keyboard.press('Tab');
      assert.equal(await page.locator('.point-style-controls summary').evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
      const pointFocus = await visibleFocus(page.locator('.point-style-controls summary'));
      check(theme, 'точка фокус', pointFocus.outline, surface.background, 3);
      await page.keyboard.press('Tab');
      assert.equal(await page.locator('.activation-help summary').evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true);
      const helpFocus = await visibleFocus(page.locator('.activation-help summary'));
      check(theme, 'довідка фокус', helpFocus.outline, surface.background, 3);
      await page.keyboard.press('Tab');
      const panelFocus = page.getByRole('button', { name: 'Розгорнути панель «Функції»', exact: true });
      check(theme, 'розгортання фокус', (await visibleFocus(panelFocus)).outline, surface.background, 3);
      await page.keyboard.press('Tab');
      const splitter = page.getByRole('separator', { name: 'Функції', exact: true });
      await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'separator');
      await settle(page);
      const focus = await visibleFocus(splitter);
      check(theme, 'resize фокус зовні', focus.outline, root.background, 3);
      check(theme, 'resize фокус усередині', focus.outline, focus.background, 3);
      const width = (await page.locator('#functions-panel').boundingBox()).width;
      await page.keyboard.press('ArrowRight'); await settle(page);
      assert.ok(Math.abs((await page.locator('#functions-panel').boundingBox()).width - width - 10) < 1);
      await artifact(page, `theme-${theme}-resize-focus.png`);
      await splitter.evaluate(element => element.blur());
      const handle = (await colors(splitter, '::after')).background;
      check(theme, 'resize ручка', handle, root.background, 3);
      await splitter.hover();
      check(theme, 'resize hover', handle, (await colors(splitter)).background, 3);
      await page.mouse.down();
      assert.notEqual(await splitter.getAttribute('data-dragging'), null);
      check(theme, 'resize active', (await colors(splitter, '::after')).background, (await colors(splitter)).background, 3);
      await page.mouse.move((await splitter.boundingBox()).x + 40, 300); await page.mouse.up();
      await page.mouse.move(0, 0); await settle(page);
      assert.ok((await page.locator('#functions-panel').boundingBox()).width > width + 10);
      await splitter.evaluate(element => element.blur());
      for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
        await page.setViewportSize(viewport); await settle(page); await noClipping(page);
        await artifact(page, `theme-${theme}-ready-${viewport.width}.png`);
      }
      await page.route('**/assets/readiness.worker-*.js', route => route.abort('failed'));
      await page.reload();
      await page.getByRole('alert').waitFor();
      const error = await colors(page.locator('.readiness-error'));
      check(theme, 'текст помилки', (await colors(page.getByRole('alert'))).color, error.background, 4.5);
      const retry = page.getByRole('button', { name: 'Повторити', exact: true });
      const button = await colors(retry);
      check(theme, 'retry текст', button.color, button.background, 4.5);
      check(theme, 'retry контур', button.background, error.background, 3);
      for(let index=0;index<40;index++){await page.keyboard.press('Tab');if(await retry.evaluate(el=>el===document.activeElement))break;}
      const retryFocus = await visibleFocus(retry);
      check(theme, 'retry фокус', retryFocus.outline, error.background, 3);
      await artifact(page, `theme-${theme}-retry-focus.png`);
      await retry.hover();
      const hover = await colors(retry);
      check(theme, 'retry hover', hover.color, hover.background, 4.5);
      await page.mouse.down();
      const active = await colors(retry);
      check(theme, 'retry active', active.color, active.background, 4.5);
      await page.mouse.move(0, 0); await page.mouse.up();
      for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport); await settle(page); await noClipping(page);
        await artifact(page, `theme-${theme}-error-${viewport.width}.png`);
      }
      await page.unroute('**/assets/readiness.worker-*.js');
      await retry.press('Enter'); await waitForPong(page);
      await expectTheme(page, theme);
      assert.equal(await page.getByRole('alert').count(), 0);
    }
    if (process.env.NNLAB_ARTIFACTS) {
      await writeFile(resolve(process.env.NNLAB_ARTIFACTS, 'theme-contrast.json'), JSON.stringify(measurements, null, 2) + '\n');
    }
  });
});
