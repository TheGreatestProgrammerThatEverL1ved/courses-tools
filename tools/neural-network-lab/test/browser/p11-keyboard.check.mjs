import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createToolServer } from '../../../../server.mjs';
import { tabToControl } from './disclosures.mjs';

const target = (page, name) => page.getByRole('button', { name, exact: true });
const c2 = new URL('../fixtures/persistence/c2-interactive.nnlab.json', import.meta.url).pathname;
const c1 = new URL('../fixtures/persistence/c1-demonstration.nnlab.json', import.meta.url).pathname;
const press = (page, key) => page.keyboard.press(key);
const focused = locator => locator.evaluate(el => document.activeElement === el);
async function assertFocus(locator, context) {
  if (!await focused(locator)) {
    const active = await locator.evaluate(el => el.ownerDocument.activeElement?.outerHTML.slice(0, 200));
    assert.fail(`${context}: no focus on ${locator}; actual: ${active}`);
  }
}

async function tab(page, locator, limit) {
  await tabToControl(page, locator, limit);
  await assertFocus(locator, 'Tab');
}

async function enter(page, locator, limit) {
  await tab(page, locator, limit);
  await press(page, 'Enter');
}

test('P11 production keyboard routes at native Chrome 200%', { timeout: 90000 }, async t => {
  const server = await createToolServer({ tool: 'neural-network-lab' });
  server.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const profile = await mkdtemp(join(tmpdir(), 'nnlab-p11-keyboard-'));
  let context;
  t.after(async () => { await context?.close(); await rm(profile, { recursive: true, force: true }); });
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome',
    headless: process.env.NNLAB_HEADED !== '1', viewport: null,
    args: ['--lang=en-US', '--window-size=1440,950'],
  });
  const settings = context.pages()[0];
  await settings.goto('chrome://settings/appearance');
  const browserZoom = settings.locator('select#zoomLevel');
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__p11HeldFiles = [];
    const Native = Worker;
    window.Worker = class extends Native {
      #wrapped = new Map();
      addEventListener(type, listener, options) {
        if (type !== 'message') return super.addEventListener(type, listener, options);
        const wrapped = event => {
          const deliver = () => typeof listener === 'function' ? listener.call(this, event) : listener.handleEvent(event);
          if (event.data.type === window.__p11HoldFileKind) window.__p11HeldFiles.push(deliver);
          else deliver();
        };
        this.#wrapped.set(listener, wrapped);
        super.addEventListener(type, wrapped, options);
      }
      removeEventListener(type, listener, options) {
        super.removeEventListener(type, type === 'message' ? this.#wrapped.get(listener) ?? listener : listener, options);
        if (type === 'message') this.#wrapped.delete(listener);
      }
    };
  });
  page.setDefaultTimeout(6500);
  await page.goto(origin);
  const dimensions = () => page.evaluate(() => ({ dpr: devicePixelRatio, width: innerWidth, scale: visualViewport.scale }));
  assert.equal(await browserZoom.inputValue(), '1');
  const ordinary = await dimensions();
  await page.getByRole('heading', { name: 'Neural Network Lab', exact: true }).waitFor();
  // A transparent profile is used: Chrome's own Appearance control changes
  // native page zoom, without CDP device metrics, pinch, CSS zoom or DPR flags.
  await browserZoom.selectOption('2');
  assert.equal(await browserZoom.inputValue(), '2');
  await page.bringToFront();
  await page.waitForFunction(({dpr, width}) => Math.abs(devicePixelRatio / dpr - 2) < .02 && Math.abs(innerWidth * 2 - width) <= 2, ordinary);
  const zoomed = await dimensions();
  assert.equal(zoomed.scale, 1);
  assert.equal(await page.locator('html').evaluate(el => getComputedStyle(el).zoom), '1');
  t.diagnostic(`Chrome native Appearance: ${JSON.stringify(ordinary)} → ${JSON.stringify(zoomed)}`);
  const artifacts = process.env.NNLAB_P11_ARTIFACTS;
  if (artifacts) await mkdir(artifacts, { recursive: true });
  const capture = async name => {
    if (!artifacts) return;
    const session = await page.context().newCDPSession(page);
    try {
      const {data} = await session.send('Page.captureScreenshot', {fromSurface: true});
      await writeFile(join(artifacts, `${name}.png`), Buffer.from(data, 'base64'));
    } finally { await session.detach(); }
  };

  const fileMenu = page.locator('summary[aria-label="Файл демонстрації"]');
  const library = page.locator('summary[aria-label="Локальна бібліотека"]');
  const documentMenu = page.locator('.header-menu').filter({ has: page.locator('.theme-control select') });
  const themeSelect = documentMenu.locator('select');
  const status = name => page.getByText(name, { exact: true });
  const holdFile = type => page.evaluate(type => { window.__p11HoldFileKind = type; }, type);
  const fileHeld = () => page.waitForFunction(() => window.__p11HeldFiles.length > 0);
  const releaseFiles = () => page.evaluate(() => {
    window.__p11HoldFileKind = undefined;
    window.__p11HeldFiles.splice(0).forEach(deliver => deliver());
  });
  const jump = async name => {
    const link = page.getByRole('navigation', { name: 'Перейти до панелі' }).getByRole('link', { name, exact: true });
    // Start at the documented shortcut for long documents; verify the focus
    // transfer, order and exit with native keyboard from that boundary.
    await link.press('Enter');
  };

  await tab(page, fileMenu, 18);
  assert.ok(await fileMenu.evaluate(el => el.matches(':focus-visible')));
  await press(page, 'Enter');
  await press(page, 'Tab');
  await assertFocus(page.getByLabel('Назва роботи', { exact: true }), 'file menu first field');
  const fileTarget = target(page, 'Імпортувати демонстрацію');
  await tab(page, fileTarget, 2);
  const chooser = page.waitForEvent('filechooser');
  await press(page, 'Enter');
  await (await chooser).setFiles(c2);
  await status('Демонстрацію відкрито.').first().waitFor();

  for (const theme of ['light', 'dark']) {
    await t.test(`200% ${theme}: plot and image modal`, async () => {
      await documentMenu.locator(':scope > summary').press('Enter');
      await tab(page, themeSelect, 2);
      await press(page, theme === 'light' ? 'Home' : 'End');
      if (await themeSelect.inputValue() !== theme) await press(page, 'ArrowDown');
      assert.equal(await themeSelect.inputValue(), theme);
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
      await press(page, 'Escape');
      await assertFocus(documentMenu.locator(':scope > summary'), 'theme Escape');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth+1),
        `${theme}: workspace must not need horizontal page scrolling at 200%`);
      await capture(`native-200-${theme}-workspace`);

      await jump('Графіки');
      // The accepted C2 movable point inserts a real Tab stop inside the
      // plane. Settle that publication before checking the symmetric route.
      await page.locator('.plot-panel[data-geometry="accepted"] [data-drag-point="c2-point"]').waitFor();
      const plane = page.getByRole('application', { name: 'Координатна площина графіка' });
      await press(page, 'Tab');
      await assertFocus(plane, 'plot panel first control');
      assert.ok(await plane.evaluate(el => el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineWidth) >= 3));
      await press(page, 'Tab');
      assert.equal(await focused(plane), false);
      await press(page, 'Shift+Tab');
      await assertFocus(plane, 'plane backward return');
      await press(page, 'ArrowRight');
      const images = page.getByRole('button', { name: /^Зображення \(/ });
      await enter(page, images, 24);
      const dialog = page.getByRole('dialog', { name: 'Зображення на площині' });
      const close = target(dialog, 'Закрити');
      await assertFocus(close, 'image modal entry');
      await press(page, 'Shift+Tab');
      assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)));
      await press(page, 'Tab');
      await assertFocus(close, 'modal wrap');
      const upload = dialog.getByLabel('Додати зображення');
      await tab(page, upload, 2);
      const invalidUpload = page.waitForEvent('filechooser');
      await press(page, 'Space');
      await (await invalidUpload).setFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('bad PNG') });
      const imageError = dialog.getByRole('alert');
      await imageError.waitFor();
      assert.match(await imageError.innerText(), /пошкоджено.*формату PNG/);
      await imageError.scrollIntoViewIfNeeded();
      await capture(`native-200-${theme}-image-error`);
      await press(page, 'Escape');
      await dialog.waitFor({ state: 'hidden' });
      await assertFocus(images, 'image modal return');
    });
  }

  await jump('Функції');
  const mathfield = page.locator('math-field').first();
  await tab(page, mathfield, 20);
  await press(page, 'Escape');
  await page.waitForFunction(el => document.activeElement !== el, await mathfield.elementHandle());
  await jump('Функції');
  const tableButton = target(page, 'Додати таблицю');
  await enter(page, tableButton, 60);
  const grid = page.locator('.data-table-editor').last();
  const input = grid.getByLabel(/^Комірка .*рядок 1$/).first();
  await tab(page, input, 120);
  await page.keyboard.type('1/0');
  await press(page, 'Enter');
  await assertFocus(input, 'cell Enter retains keyboard position');
  const cellError = grid.locator('.table-cell-error');
  await cellError.first().waitFor();
  assert.match(await cellError.first().innerText(), /На нуль|діленн|визначен/i);
  await press(page, 'Control+a');
  await page.keyboard.type('2');
  await press(page, 'Escape');
  assert.equal(await input.inputValue(), '1/0');
  await press(page, 'Tab');
  assert.equal(await focused(input), false);
  await capture('native-200-dark-table-error');

  await page.locator('.interaction-panel > details > summary').press('Enter');
  const animation = page.getByRole('button', { name: /^Пуск анімації:/ }).first();
  await tab(page, animation, 12);
  await page.waitForFunction(() => document.querySelector('.plot-panel')?.dataset.geometry === 'accepted' &&
    !document.querySelector('.plot-analysis[data-analysis-phase="waiting"]'));
  await press(page, 'Enter');
  const pause = page.getByRole('button', { name: /^Пауза анімації:/ }).first();
  await pause.waitFor().catch(async error => {
    throw Error(`${error.message}\nPlayback: ${await page.locator('.interaction-panel [role="alert"]').allTextContents()}`);
  });
  await assertFocus(pause, 'animation toggle keeps focus');
  await press(page, 'Space');
  await animation.waitFor();

  await library.press('Enter');
  const save = target(page, 'Зберегти поточну роботу');
  await tab(page, save, 3);
  await page.waitForFunction(() => document.querySelector('.local-library button')?.getAttribute('aria-disabled') === 'false');
  await press(page, 'Enter');
  await status('Збережено нову ревізію.').waitFor();
  await assertFocus(save, 'library save keeps keyboard position');
  await press(page, 'Enter');
  const addRevision = target(page, 'Додати ревізію');
  await tab(page, addRevision, 3);
  await holdFile('exported');
  await press(page, 'Enter');
  await fileHeld();
  await assertFocus(save, 'pending revision returns focus to save');
  assert.equal(await save.getAttribute('aria-disabled'), 'true');
  await press(page, 'Enter'); // neither another save nor a second confirmation
  await releaseFiles();
  await status('Збережено нову ревізію.').waitFor();
  await page.getByRole('button', {name: /· №2 · поточна робота/}).waitFor();
  assert.equal(await page.getByRole('button', {name: /· №3 · поточна робота/}).count(), 0);
  await assertFocus(save, 'settled revision keeps save focus');
  await capture('native-200-dark-library');
  await press(page, 'Escape');
  await assertFocus(library, 'Library Escape restores summary');

  // After the save, make a dirty edit and verify actual import dialog Escape.
  await fileMenu.press('Enter');
  const title = page.getByLabel('Назва роботи', { exact: true });
  await tab(page, title, 1);
  await page.keyboard.press('End');
  await page.keyboard.type(' P11');
  await press(page, 'Enter');
  await tab(page, fileTarget, 2);
  const dirtyChooser = page.waitForEvent('filechooser');
  await press(page, 'Enter');
  await (await dirtyChooser).setFiles(c2);
  const discard = page.getByRole('dialog', { name: 'Замінити незбережену роботу?' });
  await assertFocus(target(discard, 'Закрити'), 'dirty modal entry');
  await press(page, 'Escape');
  await discard.waitFor({ state: 'hidden' });
  await assertFocus(fileMenu, 'dirty modal returns to visible file menu');

  await holdFile('prepared');
  await page.getByLabel('Файл .nnlab.json', {exact: true}).setInputFiles(c2);
  await fileHeld();
  const cancelValidation = target(page, 'Скасувати перевірку');
  await enter(page, cancelValidation, 5);
  await status('Імпорт скасовано.').waitFor();
  await assertFocus(fileMenu, 'validation cancel returns to file summary');
  await releaseFiles();
  assert.equal(await discard.count(), 0);

  // Reuse the same file input for the error case without opening a third
  // browser picker; activation is already asserted in the two paths above.
  await page.getByLabel('Файл .nnlab.json', {exact: true}).setInputFiles({
    name: 'broken.nnlab.json', mimeType: 'application/json', buffer: Buffer.from('{'),
  });
  const fileError = page.locator('.file-status-row [role="alert"]');
  await fileError.waitFor();
  assert.match(await fileError.innerText(), /JSON/);
  assert.equal(await target(page, 'Призупинити все').isVisible(), true);

  await page.reload(); // clean document, same isolated Chrome profile and native zoom
  // Fixture setup only. The real file chooser keyboard route was exercised
  // above; this scene checks the network controls, not another picker click.
  await page.getByLabel('Файл .nnlab.json', {exact: true}).setInputFiles(c1);
  await status('Демонстрацію відкрито.').first().waitFor();
  await jump('Нейромережа');
  const camera = page.getByRole('application', { name: 'Навігація схеми нейромережі' });
  await tab(page, camera, 14);
  const beforeX = Number(await camera.getAttribute('data-network-x'));
  await press(page, 'ArrowRight');
  assert.equal(Number(await camera.getAttribute('data-network-x')), beforeX + 10);
  const neuron = page.getByRole('button', { name: 'Нейрон h1,1', exact: true });
  await enter(page, neuron, 12);
  await assertFocus(neuron, 'neuron selection');
  const inspector = target(page, 'Відкрити інспектор');
  await enter(page, inspector, 40);
  const networkDialog = page.getByRole('dialog');
  await assertFocus(target(networkDialog, 'Закрити'), 'network modal entry');
  const weight = networkDialog.getByLabel('Точне значення w x1 → h1,1', {exact: true});
  assert.equal(await weight.inputValue(), '1');
  await tab(page, weight, 6);
  await press(page, 'Control+a');
  await press(page, 'Digit2');
  await press(page, 'Enter');
  // C1 x=(2,1), h=(2·2+1,1)=(5,1), so y1=1+2·5−1=10.
  await page.locator('[data-output-id="c1-y1"]').filter({hasText: /^y1 = 10$/}).waitFor();
  await capture('native-200-dark-network-dialog');
  await press(page, 'Control+a');
  await page.keyboard.type('1e-');
  await press(page, 'Enter');
  await networkDialog.getByRole('alert').filter({hasText: 'Введіть завершене скінченне число.'}).waitFor();
  await press(page, 'Escape');
  assert.equal(await networkDialog.isVisible(), true, 'local Escape cancels the weight draft first');
  assert.equal(await weight.inputValue(), '2');
  await press(page, 'Escape');
  await networkDialog.waitFor({state: 'hidden'});
  await assertFocus(inspector, 'network modal return');

  await press(page, 'Enter');
  const bounds = networkDialog.getByText('Діапазон w x1 → h1,1', {exact:true});
  await enter(page, bounds, 12);
  const min = networkDialog.getByLabel('min w x1 → h1,1', {exact:true});
  await tab(page, min, 3);
  await press(page, 'Control+a');
  await page.keyboard.type('6'); // C1 max = 5
  await enter(page, networkDialog.getByRole('button',{name:'Застосувати діапазон',exact:true}).first(), 5);
  await networkDialog.getByRole('alert').waitFor();
  await tabToControl(page, weight, 6, 'Shift+Tab');
  assert.equal(await weight.getAttribute('aria-invalid'), 'false', 'range error belongs to the range, not the exact field');
  await press(page, 'Escape');
  await networkDialog.waitFor({state: 'hidden'});
  await assertFocus(inspector, 'range error does not trap the exact input');

  await jump('Функції');
  const add = target(page, 'Додати вираз');
  await enter(page, add, 12);
  const newFormula = page.locator('math-field').last();
  await page.waitForFunction(() => document.activeElement?.shadowRoot?.activeElement?.matches('[part="keyboard-sink"]'));
  await assertFocus(newFormula, 'added MathLive row');
  await page.keyboard.type('2+3');
  await press(page, 'Enter');
  await newFormula.locator('xpath=ancestor::*[@data-item-id]').locator('.row-result').filter({hasText: /^= 5$/}).waitFor();
});
