import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createToolServer } from '../../../../server.mjs';
import { chooseTheme, preset, reveal, rowMenu } from './disclosures.mjs';
import { observeWorkers } from './worker-observer.mjs';

// REQUIREMENTS.md: z1=5x−5, z2=5x−15, y=h1−h2. Keep the
// oracle independent of the app's model, activation, and plotting modules.
const sigma = z => 1 / (1 + Math.exp(-z));
function oracle(x, { activation = 'sigmoid', weight = -1, bias = 0 } = {}) {
  const z = [5*x - 5, 5*x - 15];
  const h = activation === 'identity' ? z : z.map(sigma);
  return { z, h, y: h[0] + weight*h[1] + bias };
}
const table = [
  [0, 0.006692851, 0.000000306, 0.006692545],
  [2, 0.993307149, 0.006692851, 0.986614298],
  [4, 0.999999694, 0.993307149, 0.006692545],
];
function close(actual, expected, label, tolerance = 1e-9) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected}, got ${actual} (tolerance ${tolerance})`);
}
const button = (page, name) => page.getByRole('button', { name, exact: true, includeHidden: true });
const undo = page => button(page, 'Скасувати зміну списку');
const redo = page => button(page, 'Повторити зміну списку');
const exactField = (page, label) => page.getByLabel(`Точне значення ${label}`, { exact: true });
async function exact(page, label, value) {
  const field = await reveal(exactField(page, label));
  await field.fill(String(value));
  await field.press('Enter');
  assert.equal(await field.inputValue(), String(value), label);
}
async function inspector(page, label) {
  await button(page, `Нейрон ${label}`).click();
  const panel = page.locator('#controls-panel .parameter-inspector');
  await reveal(panel.locator('.neuron-calculation > summary'));
  assert.equal(await panel.locator('h3').textContent(), label);
  return panel;
}
async function checkFrame(page, id, x, step, options = {}) {
  const expected = oracle(x, options);
  // The wire observation alone is not proof of acceptance: require the
  // current accepted DOM, exact visible forward output, and the two SVG objects.
  const state = await page.waitForFunction(({ id, x, y }) => {
    const worker = window.__workerTraffic.find(w => !w.terminated && w.requests.some(r => r.type === 'evaluate'));
    const request = worker?.requests.filter(r => r.type === 'evaluate').at(-1);
    if (!request) return false;
    const frame = worker.responses.findLast(r => r.type === 'result' && r.requestId === request.requestId
      && r.sessionId === request.sessionId && r.documentEpoch === request.documentEpoch);
    const panel = document.querySelector('.plot-panel[data-geometry="accepted"][aria-busy="false"]');
    const output = document.querySelector('.network-diagram[aria-busy="false"] [data-output-id]');
    const displayed = Number(output?.querySelector('.readonly-number')?.title ?? output?.textContent.split(' = ')[1]);
    const selector = `[data-item-id="${CSS.escape(id)}"]`;
    const paths = [...(panel?.querySelectorAll(`.plot-renderer path${selector}`) ?? [])]
      .filter(node => getComputedStyle(node).visibility === 'visible' && node.getTotalLength() > 0);
    const marker = panel?.querySelector(`.numeric-plot-point[data-item-id="${CSS.escape(`${id}:current`)}"]`);
    const v = frame?.geometry?.viewport;
    if (!v || !output || Math.abs(displayed - y) > 1e-9 || !Number.isFinite(displayed)
      || !paths.length || !marker || getComputedStyle(marker).visibility !== 'visible'
      || Object.values(frame.network?.forward?.inputs ?? {})[0] !== x) return false;
    const sx = (x - v.xMin) * v.width / (v.xMax - v.xMin);
    const sy = (v.yMax - y) * v.height / (v.yMax - v.yMin);
    const cx = marker.cx.baseVal.value, cy = marker.cy.baseVal.value;
    if (Math.abs(cx - sx) > .02 || Math.abs(cy - sy) > .02) return false;
    // Find where the rendered polyline crosses current X, in actual SVG pixels.
    const renderedYs = paths.flatMap(path => {
      let low = 0, high = path.getTotalLength();
      if (path.getPointAtLength(low).x > sx || path.getPointAtLength(high).x < sx) return [];
      for (let i = 0; i < 24; ++i) {
        const mid = (low + high) / 2;
        if (path.getPointAtLength(mid).x < sx) low = mid;
        else high = mid;
      }
      return [path.getPointAtLength((low + high) / 2).y];
    });
    return { frame, displayed, cx, cy, sx, sy, renderedYs };
  }, { id, x, y: expected.y }).then(h => h.jsonValue()).catch(async error => {
    const observed = await page.evaluate(id => ({
      phase: document.querySelector('.plot-panel')?.dataset.phase,
      geometry: document.querySelector('.plot-panel')?.dataset.geometry,
      output: document.querySelector('[data-network-outputs]')?.textContent,
      latest: window.__workerTraffic.flatMap(w => w.responses).filter(r => r.type === 'result')
        .at(-1)?.network?.points[id],
    }), id);
    throw new Error(`${step}: expected current x=${x}, y=${expected.y}, accepted SVG curve/marker; got ${JSON.stringify(observed)}`, { cause: error });
  });
  const { frame, displayed, cx, cy, sx, sy, renderedYs } = state;
  close(displayed, expected.y, `${step}: visible forward`);
  close(cx, sx, `${step}: SVG marker X`, .02);
  close(cy, sy, `${step}: SVG marker Y`, .02);
  assert.equal(renderedYs.length, 1, `${step}: visible curve spanning current X`);
  close(renderedYs[0], sy, `${step}: SVG curve at current X`, 1);
  const point = frame.network.points[id].coordinates;
  assert.equal(point[0], x, `${step}: linked point X`);
  close(point[1], expected.y, `${step}: linked point Y`);
  const curve = frame.geometry.curves.find(row => row.id === id)?.result;
  assert.ok(curve?.ok, `${step}: linked curve ${JSON.stringify(curve)}`);
  const samples = curve.value.segments.flat();
  assert.ok(samples.length >= 8 && Math.min(...samples.map(p => p[0])) <= 0
    && Math.max(...samples.map(p => p[0])) >= 4, `${step}: non-vacuous sample coverage`);
  for (const [u, v] of samples) close(v, oracle(u, options).y, `${step}: curve at ${u}`);
  assert.equal(await exactField(page, 'x1').inputValue(), String(x), `${step}: sweep never overwrites x1`);
}

test('P11 learning: control network, linked accepted graph, history and portable editing in production', { timeout: 90000 }, async t => {
  const server = await createToolServer({ tool: 'neural-network-lab' });
  let browser;
  t.after(async () => {
    try { await browser?.close(); }
    finally {
      server.closeAllConnections();
      if (server.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome' });
  const errors = [];
  async function open(options = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, ...options });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    await observeWorkers(page);
    assert.equal((await page.goto(origin)).status(), 200);
    await page.locator('math-field').first().waitFor();
    return page;
  }
  const page = await open();
  await preset(page, 'Контрольний приклад');
  await page.getByLabel('Налаштування площини', { exact: true }).click();
  await page.getByLabel('y максимум', { exact: true }).fill('12'); // Make Identity=10 visible, not clipped.
  await button(page, 'Застосувати').click();
  await page.getByRole('dialog', { name: 'Координатна площина', exact: true }).press('Escape');
  await button(page, 'Вписати схему').click();
  const row = page.locator('.calculator-item').filter({ has: page.locator('[data-linked-formula]') });
  const id = await row.getAttribute('data-item-id');
  assert.ok(id);
  await rowMenu(row);
  const formula = row.locator('[data-linked-formula]');
  assert.ok(await formula.isVisible());
  assert.match(await row.locator('.linked-source').textContent(), /y1/);
  const hidden = await reveal(page.getByLabel('Активація шару 1', { exact: true }));
  const outputActivation = page.getByLabel('Активація шару 2', { exact: true });
  assert.equal(await hidden.inputValue(), 'sigmoid');
  assert.equal(await outputActivation.inputValue(), 'identity');
  const mode = async (activation, label) => {
    for (const [x, h1, h2, y] of table) {
      await exact(page, 'x1', x);
      await checkFrame(page, id, x, `${label}, x=${x}`, { activation });
      if (activation === 'sigmoid') {
        const expected = oracle(x);
        close(expected.y, y, 'specification table y');
        close(expected.h[0], h1, 'specification table h1');
        close(expected.h[1], h2, 'specification table h2');
      }
      for (const [i, name] of ['h1,1', 'h1,2'].entries()) {
        const panel = await inspector(page, name);
        const bias = [-5, -15][i], expected = oracle(x, { activation });
        assert.equal(await exactField(page, `w x1 → ${name}`).inputValue(), '5');
        assert.equal(await exactField(page, `bias ${name}`).inputValue(), String(bias));
        assert.equal(await panel.locator('[data-neuron-substitution]').textContent(),
          `z = (5) × (${x}) + (${bias}) = ${expected.z[i]}`);
        const applied = panel.getByText(`a = ${activation}(z) =`, { exact: false });
        assert.ok(await applied.isVisible());
        const shown = Number((await applied.textContent()).split(' = ').at(-1));
        close(shown, activation === 'sigmoid' ? [h1, h2][i] : expected.z[i], `${label}: ${name} activation`);
      }
    }
  };
  await mode('sigmoid', 'initial Sigmoid');
  await hidden.selectOption('identity');
  await mode('identity', 'Identity');
  await hidden.selectOption('sigmoid');
  await mode('sigmoid', 'restored Sigmoid');
  assert.equal(await outputActivation.inputValue(), 'identity');
  await exact(page, 'x1', 2);
  const outPanel = await inspector(page, 'y1');
  const checkOutputFormula = async (p, shownFormula, weight, bias) => {
    assert.equal(await shownFormula.textContent(), `((1)*(h1,1)+(${weight})*(h1,2)+(${bias}))`);
    const substitution = p.locator('[data-neuron-substitution]');
    assert.ok(await substitution.isVisible());
    const text = await substitution.textContent();
    assert.match(text, new RegExp(`^z = \\(1\\) × \\([^)]+\\) \\+ \\(${weight}\\) × \\([^)]+\\) \\+ \\(${bias}\\) = `));
    close(Number(text.split(' = ').at(-1)), oracle(2, { weight, bias }).y, 'output substitution');
  };
  await checkFrame(page, id, 2, 'before exact weight edit');
  await checkOutputFormula(outPanel, formula, -1, 0);
  assert.equal(await exactField(page, 'w h1,1 → y1').inputValue(), '1');
  assert.equal(await exactField(page, 'bias y1').inputValue(), '0');
  assert.ok(await button(page, 'h1,2 → y1, weight -1').isVisible());
  await exact(page, 'w h1,2 → y1', -2);
  await checkFrame(page, id, 2, 'edit weight to −2', { weight: -2 });
  await checkOutputFormula(outPanel, formula, -2, 0);
  await undo(page).click();
  await checkFrame(page, id, 2, 'Undo weight');
  await checkOutputFormula(outPanel, formula, -1, 0);
  await redo(page).click();
  await checkFrame(page, id, 2, 'Redo weight', { weight: -2 });
  await checkOutputFormula(outPanel, formula, -2, 0);
  assert.equal(await exactField(page, 'w h1,2 → y1').inputValue(), '-2');

  for (const theme of ['dark', 'light']) {
    await chooseTheme(page, theme);
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    for (const name of ['Функції', 'Графіки', 'Нейромережа', 'Пульт']) {
      assert.ok(await page.getByRole('heading', { name, exact: true }).isVisible(), `${theme}: ${name}`);
    }
    await checkFrame(page, id, 2, `${theme} theme preserves work`, { weight: -2 });
    await checkOutputFormula(outPanel, formula, -2, 0);
  }

  const title = await reveal(page.getByLabel('Назва роботи', { exact: true }));
  await title.fill('P11 контроль');
  await title.press('Enter');
  const [download] = await Promise.all([
    page.waitForEvent('download'), button(page, 'Експортувати демонстрацію').click(),
  ]);
  const filename = download.suggestedFilename();
  assert.equal(filename, 'P11 контроль.nnlab.json');
  const bytes = await readFile(await download.path());
  const raw = JSON.parse(bytes.toString());
  assert.equal(raw.schemaVersion, 1);
  assert.deepEqual(raw.document.network.layers.map(layer => [
    layer.activation, layer.neurons.map(n => [n.weights.map(w => w.value), n.bias.value]),
  ]), [['sigmoid', [[[5], -5], [[5], -15]]], ['identity', [[[1, -2], 0]]]]);
  assert.equal(raw.document.network.inputs[0].value, 2);
  assert.ok(raw.document.items.some(item => item.id === id && item.binding?.quantity === 'a'));

  const fresh = await open();
  assert.equal(await fresh.locator('.network-diagram').count(), 0);
  const importButton = await reveal(button(fresh, 'Імпортувати демонстрацію'));
  const [chooser] = await Promise.all([fresh.waitForEvent('filechooser'), importButton.click()]);
  await chooser.setFiles({ name: filename, mimeType: 'application/json', buffer: bytes });
  await checkFrame(fresh, id, 2, 'fresh-context import', { weight: -2 });
  assert.equal(await undo(fresh).isDisabled(), true, 'import starts with empty Undo history');
  assert.equal(await redo(fresh).isDisabled(), true, 'import starts with empty Redo history');
  assert.equal(await fresh.getByLabel('Назва роботи', { exact: true }).inputValue(), 'P11 контроль');
  const freshRow = fresh.locator(`.calculator-item[data-item-id="${id}"]`);
  await rowMenu(freshRow);
  await button(fresh, 'Вписати схему').click();
  const freshPanel = await inspector(fresh, 'y1');
  const freshFormula = freshRow.locator('[data-linked-formula]');
  await checkOutputFormula(freshPanel, freshFormula, -2, 0);
  await exact(fresh, 'bias y1', 0.5);
  await checkFrame(fresh, id, 2, 'edit imported bias', { weight: -2, bias: 0.5 });
  await checkOutputFormula(freshPanel, freshFormula, -2, 0.5);
  const biasField = exactField(fresh, 'bias y1');
  const numeric = freshPanel.locator('.network-number').filter({ has: biasField });
  await biasField.fill('1e-');
  await biasField.press('Enter');
  assert.equal(await biasField.getAttribute('aria-invalid'), 'true');
  assert.equal(await numeric.getByRole('alert').textContent(), 'Введіть завершене скінченне число.');
  await checkFrame(fresh, id, 2, 'invalid bias draft leaves accepted values', { weight: -2, bias: 0.5 });
  await biasField.press('Escape');
  assert.equal(await biasField.inputValue(), '0.5');
  await numeric.getByText('Діапазон bias y1', { exact: true }).click();
  await numeric.getByLabel('min bias y1', { exact: true }).fill('-100');
  await numeric.getByLabel('max bias y1', { exact: true }).fill('100');
  await button(numeric, 'Застосувати діапазон').click();
  const range = numeric.getByRole('slider', { name: 'Слайдер bias y1', exact: true });
  assert.equal(await range.getAttribute('min'), '-100');
  assert.equal(await range.getAttribute('max'), '100');
  await checkFrame(fresh, id, 2, 'slider bounds preserve imported bias', { weight: -2, bias: 0.5 });

  const calc = await open({ permissions: ['clipboard-read', 'clipboard-write'] });
  const focusEditor = async field => {
    await field.click();
    await calc.waitForFunction(() => document.activeElement?.shadowRoot?.activeElement?.matches('[part="keyboard-sink"]'));
  };
  const paste = async (field, text, replace = false) => {
    await calc.evaluate(text => navigator.clipboard.writeText(text), text);
    await focusEditor(field);
    if (replace) await calc.keyboard.press('Control+a');
    await calc.keyboard.press('Control+v');
    await calc.keyboard.press('Enter');
  };
  await paste(calc.locator('math-field').first(), 'f(x)=x^2\ng(x)=2x+1\n(2,4)');
  const rows = calc.locator('.calculator-item[data-item-kind="math"]');
  await rows.nth(2).waitFor();
  const [fId, gId, pointId] = await rows.evaluateAll(nodes => nodes.map(node => node.dataset.itemId));
  const accepted = calc.locator('.plot-panel[data-geometry="accepted"][aria-busy="false"]');
  const svgPath = id => accepted.locator(`.plot-renderer path[data-item-id="${id}"]:visible`).first();
  const marker = accepted.locator(`.numeric-plot-point[data-item-id="${pointId}"]`);
  const calcFrame = async (xMin, ids) => {
    const handle = await calc.waitForFunction(({ xMin, ids }) => {
      const worker = window.__workerTraffic.find(w => !w.terminated && w.requests.some(r => r.type === 'evaluate'));
      const q = worker?.requests.filter(r => r.type === 'evaluate').at(-1);
      const result = worker?.responses.findLast(r => r.type === 'result' && r.requestId === q?.requestId);
      return result?.geometry?.viewport.xMin === xMin
        && ids.every(id => result.geometry.curves.some(row => row.id === id && row.result.ok))
        && document.querySelector('.plot-panel[data-geometry="accepted"][aria-busy="false"]') && result.geometry;
    }, { xMin, ids });
    return handle.jsonValue();
  };
  const checkScene = async (xMin, functions) => {
    const geometry = await calcFrame(xMin, [pointId, ...functions.map(([id]) => id)]);
    assert.deepEqual(geometry.curves.find(r => r.id === pointId).result.value.coordinates, [2, 4]);
    for (const [id, y] of functions) {
      const samples = geometry.curves.find(r => r.id === id).result.value.segments.flat();
      assert.ok(samples.length >= 8);
      for (const [x, actual] of samples.slice(1, -1)) close(actual, y(x), `A-02/03 ${id} at ${x}`, .1);
    }
    const v = geometry.viewport;
    const [cx, cy] = await marker.evaluate(el => [el.cx.baseVal.value, el.cy.baseVal.value]);
    close(cx, (2 - v.xMin) * v.width / (v.xMax - v.xMin), 'A-02 marker X', .02);
    close(cy, (v.yMax - 4) * v.height / (v.yMax - v.yMin), 'A-02 marker Y', .02);
  };
  const original = [[fId, x => x*x], [gId, x => 2*x+1]];
  await checkScene(-10, original);
  const look = path => path.evaluate(el => {
    const css = getComputedStyle(el);
    return [css.stroke, css.strokeDasharray];
  });
  const gLook = await look(svgPath(gId));
  await rowMenu(rows.first());
  await button(calc, 'Обрати рядок 1').click();
  await calc.getByText('Вигляд кривої', { exact: true }).click();
  await calc.getByLabel('Колір лінії', { exact: true }).selectOption('custom');
  await calc.getByLabel('Власний колір', { exact: true }).fill('#204080');
  await calc.getByRole('combobox', { name: 'Стиль лінії' }).selectOption('dashed');
  await calc.waitForFunction(id => [...document.querySelectorAll(`.plot-renderer path[data-item-id="${CSS.escape(id)}"]`)]
    .some(path => getComputedStyle(path).stroke === 'rgb(32, 64, 128)'
      && getComputedStyle(path).strokeDasharray !== 'none'), fId);
  const fLook = await look(svgPath(fId));
  assert.equal(fLook[0], 'rgb(32, 64, 128)');
  assert.notEqual(fLook[1], 'none');
  const visible = rows.first().locator('.row-visibility');
  await visible.click();
  await svgPath(fId).waitFor({ state: 'hidden' });
  await button(calc, 'Збільшити масштаб').click();
  await checkScene(-5, original);
  assert.deepEqual(await look(svgPath(gId)), gLook);
  assert.equal(await visible.getAttribute('aria-pressed'), 'false');
  await visible.click();
  assert.deepEqual(await look(svgPath(fId)), fLook, 'zoom and visibility preserve f styling');
  await visible.click();
  await paste(rows.nth(1).locator('math-field'), 'g(x)=f(x)+1', true);
  // Unlike the zoom state, the viewport is unchanged here: wait for the
  // concrete dependency change, not just any accepted frame.
  await calc.waitForFunction(id => window.__workerTraffic.flatMap(w => w.responses)
    .filter(r => r.type === 'result' && r.geometry).at(-1)?.geometry.curves
    .some(r => r.id === id && /f/.test(r.source)), gId);
  await checkScene(-5, [[gId, x => x*x+1]]);
  assert.equal(await visible.getAttribute('aria-pressed'), 'false');

  await button(calc, 'Додати вираз').click();
  const invalid = rows.last().locator('math-field');
  await rows.nth(3).waitFor();
  await focusEditor(invalid);
  await calc.keyboard.type('1+');
  await calc.keyboard.press('Enter');
  const diagnostic = rows.last().locator('.row-result');
  await diagnostic.filter({ hasText: 'syntax-error' }).waitFor().catch(async error => {
    throw new Error(`A-09: expected local syntax-error for 1+; source=${await invalid.evaluate(el => el.value)}, diagnostic=${await diagnostic.textContent()}`, { cause: error });
  });
  await checkScene(-5, [[gId, x => x*x+1]]);
  assert.deepEqual(errors, []);
});
