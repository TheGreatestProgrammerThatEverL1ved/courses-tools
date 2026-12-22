import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createToolServer } from '../../../../server.mjs';
import { exportDemonstration, openInteraction, reveal, rowMenu } from './disclosures.mjs';

const fixture = new URL('../fixtures/persistence/p11-portable-lesson.nnlab.json', import.meta.url);
const c2 = new URL('../fixtures/persistence/c2-interactive.nnlab.json', import.meta.url);
const name = 'p11-portable-lesson.nnlab.json';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const accepted = panel => panel.locator('[data-geometry="accepted"][aria-busy="false"]');
const output = (page, item) => page.locator(`[data-result-id="${item}"]`);

test('P11 lesson export: clean paused import, linked output, and image action → point/line/Tone', { timeout: 45000 }, async t => {
  const bytes = await readFile(fixture);
  const expected = JSON.parse(bytes), original = JSON.parse(await readFile(c2));
  const sample = file => file.document.items.find(item => item.id === 'c2-random').randomSamples;
  assert.deepEqual(sample(expected), sample(original));
  assert.deepEqual(expected.resources, original.resources);
  const linked = expected.document.items.find(item => item.binding).id;

  const harness = process.env.NNLAB_P11_HARNESS_URL;
  const server = harness ? null : await createToolServer({ tool: 'neural-network-lab' });
  let browser;
  t.after(async () => {
    try { await browser?.close(); }
    finally {
      if (server) {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
      }
    }
  });
  if (server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    window.__lessonTones = [];
    const native = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const oscillator = native.call(this), frequency = oscillator.frequency;
      const set = frequency.setValueAtTime;
      const values = [];
      window.__lessonTones.push(values);
      frequency.setValueAtTime = function (value, time) {
        values.push(value);
        return set.call(this, value, time);
      };
      return oscillator;
    };
  });
  await page.goto(harness ?? `http://127.0.0.1:${server.address().port}`);
  const input = page.getByLabel('Файл .nnlab.json', { exact: true });
  await input.setInputFiles({ name, mimeType: 'application/json', buffer: bytes });
  await page.getByText('Демонстрацію відкрито.', { exact: true }).first().waitFor();
  const plot = accepted(page);
  const image = plot.locator('[data-image-id="c2-marker"][data-click-image-loaded]');
  const marker = plot.locator('.numeric-plot-point[data-item-id="c2-point"]');
  const line = plot.locator('path[data-item-id="c2-line"]').first();
  await marker.waitFor();
  await image.waitFor();
  await plot.locator(`path[data-item-id="${linked}"]`).first().waitFor();
  const networkOutput = page.locator('.network-diagram[aria-busy="false"] [data-output-id]');
  const waitNetwork = value => page.waitForFunction(value => {
    const out = document.querySelector('.network-diagram[aria-busy="false"] [data-output-id]');
    return Math.abs(Number(out?.querySelector('.readonly-number')?.title ?? out?.textContent.split(' = ')[1]) - value) < 1e-9;
  }, value);
  await waitNetwork(0.986614298);
  await page.locator('.interaction-panel > details > summary').click();
  await page.getByRole('button', { name: /^Пуск анімації:/ }).waitFor();
  await button(page, 'Запустити ticker').waitFor();
  await button(page, 'Відтворити тон').waitFor();
  const reexport = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), exportDemonstration(page)]);
    return JSON.parse(await readFile(await file.path()));
  };
  assert.deepEqual(await reexport(), expected);
  assert.deepEqual(await page.evaluate(() => window.__lessonTones), []);
  await openInteraction(page, 'tone');
  assert.equal(await page.getByLabel('Джерело частоти').inputValue(), 'p11-frequency');
  assert.equal(await page.getByLabel('Джерело гучності').inputValue(), 'p11-volume');

  await openInteraction(page, 'actions');
  const increment = button(page, 'Виконати: Крок a');
  await increment.click();
  await output(page, 'c2-a').and(page.locator('[aria-busy="false"]')).filter({ hasText: /^= 2$/ }).waitFor({ state: 'attached' });
  await button(page, 'Скасувати зміну списку').click();
  await output(page, 'p11-frequency').and(page.locator('[aria-busy="false"]')).filter({ hasText: /^= 385$/ }).waitFor();
  const oldPoint = await marker.getAttribute('cy'), oldLine = await line.getAttribute('d');
  await button(page, 'Відтворити тон').click();
  await page.waitForFunction(() => window.__lessonTones[0]?.at(-1) === 385);
  // The image lies under the graph renderer. Exercise the board hit test
  // with native mouse input at the transformed raster center.
  await image.scrollIntoViewIfNeeded();
  const { x, y } = await image.evaluate(el => {
    const matrix = el.getScreenCTM();
    return { x: matrix.e, y: matrix.f };
  });
  await page.mouse.click(x, y);
  await output(page, 'c2-a').and(page.locator('[aria-busy="false"]')).filter({ hasText: /^= 3$/ }).waitFor({ state: 'attached' });
  await output(page, 'p11-volume').filter({ hasText: '= 0.1' }).waitFor();
  await page.waitForFunction(() => window.__lessonTones[0]?.at(-1) === 495);
  await button(page, 'Вимкнути звук').click();
  await button(page, 'Відтворити тон').waitFor();
  assert.deepEqual(await page.evaluate(() => window.__lessonTones), [[385, 495]]);
  assert.notEqual(await marker.getAttribute('cy'), oldPoint);
  assert.notEqual(await line.getAttribute('d'), oldLine);

  const row = page.locator(`.calculator-item[data-item-id="${linked}"]`);
  await rowMenu(row);
  await button(row, 'Створити незалежну копію').click();
  const activation = await reveal(page.getByLabel('Активація шару 1', { exact: true }));
  await activation.selectOption('identity');
  await waitNetwork(10);
  assert.equal(await networkOutput.count(), 1);
  const edited = await reexport();
  assert.deepEqual(sample(edited), sample(original));
  assert.ok(edited.document.items.some(item => !item.binding && !expected.document.items.some(old => old.id === item.id)));
});
