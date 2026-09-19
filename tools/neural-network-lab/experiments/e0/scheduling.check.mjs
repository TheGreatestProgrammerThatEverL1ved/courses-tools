import assert from 'node:assert/strict';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
export async function checkScheduling(page) {
  await page.evaluate(() => window.e0.startScheduling());
  await page.waitForFunction(() => window.e0.scheduling.compute.ready && window.e0.scheduling.analysis.ready);
  // Перший швидкий результат повторно надходить ПІСЛЯ новішого.
  await page.evaluate(() => window.e0.scheduling.compute.submit({ kind: 'network', documentEpoch: 1, revision: 0, x: 2, weight: 5, replayDelay: 800 }));
  await page.waitForFunction(() => window.e0.scheduling.frames.length === 1);
  await page.evaluate(() => {
    window.e0.scheduling.analysis.submit({ kind: 'analysis', documentEpoch: 1, revision: 1, duration: 6000 });
    // Довга активна network task примусово створює pending replacement.
    window.e0.scheduling.compute.submit({ kind: 'network', documentEpoch: 1, revision: 0, x: 2, weight: -4, delay: 300 });
  });
  await page.waitForFunction(() => window.e0.scheduling.analysis.started);
  const edits = await page.evaluate(async () => {
    const input = document.querySelector('#weight');
    const t = performance.now();
    for (let i = 0; i < 240; i++) {
      input.value = String(4 + i / 240);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 1000 / 120));
    }
    input.value = '5'; input.dispatchEvent(new Event('input', { bubbles: true }));
    return { count: 241, duration: performance.now() - t };
  });
  // Справжній клавіатурний ввід також доступний під час analysis Worker.
  await page.locator('#weight').focus(); await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => !window.e0.scheduling.compute.active && !window.e0.scheduling.compute.pending);
  const during = await page.evaluate(() => window.e0.scheduling.snapshot());
  assert.ok(during.analysisActive, 'Незалежний аналіз іще триває, група мережі вже готова');
  assert.ok(during.frames.length > 10);
  assert.ok(during.computeStats.replaced > 0);
  assert.ok(during.computeStats.stale >= 2, 'Затримана та повторна стара відповіді відкинуті');
  assert.equal(during.computeStats.maxPending, 1);
  near(during.latest.weight, 5.01);
  for (const frame of during.frames) {
    assert.equal(frame.formula, `${frame.weight}*x-5`);
    const expected = 1 / (1 + Math.exp(-(frame.weight * 2 - 5))) - 1 / (1 + Math.exp(5));
    near(frame.values.y, expected); near(frame.point[1], expected); near(frame.sampleAtInput, expected);
    near(frame.drawn.pointY, expected); near(frame.drawn.curveAtInput, expected); assert.ok(frame.drawn.pathBytes > 100);
  }
  assert.ok(during.frames.slice(1).some(f => f.analysisPending));
  await page.waitForFunction(() => !window.e0.scheduling.analysis.active);
  const complete = await page.evaluate(() => window.e0.scheduling.snapshot());
  assert.equal(complete.analysisEvents.at(-1).status, 'ok');
  near(complete.analysisEvents.at(-1).fit.parameterValues[0], 2);
  // Зміна epoch під час повільного старого обчислення.
  await page.evaluate(() => {
    const s = window.e0.scheduling;
    s.compute.submit({ kind: 'network', documentEpoch: 1, revision: 900, x: 2, weight: 2, delay: 200 });
    s.changeEpoch();
    s.compute.submit({ kind: 'network', documentEpoch: 2, revision: 1, x: 2, weight: 5, activation: 'identity' });
  });
  await page.waitForFunction(() => window.e0.scheduling.snapshot().latest?.documentEpoch === 2);
  near(await page.evaluate(() => window.e0.scheduling.snapshot().latest.values.y), 10);
  // Cooperative cancellation після реального started.
  await page.evaluate(() => {
    const a = window.e0.scheduling.analysis; a.started = null;
    a.submit({ kind: 'analysis', documentEpoch: 2, revision: 2, duration: 5000 });
  });
  await page.waitForFunction(() => window.e0.scheduling.analysis.started);
  const cancelAt = Date.now(); await page.evaluate(() => window.e0.scheduling.analysis.cancel());
  await page.waitForFunction(() => !window.e0.scheduling.analysis.active);
  const cancelMs = Date.now() - cancelAt;
  assert.ok(cancelMs < 1000);
  // Монолітний нескінченний виклик: timeout мусить реально завершити Worker.
  await page.evaluate(() => {
    const a = window.e0.scheduling.analysis; a.watchdog = 250; a.started = null;
    a.submit({ kind: 'hang', documentEpoch: 2, revision: 3 });
  });
  await page.waitForFunction(() => window.e0.scheduling.analysis.stats.restarts >= 1 && window.e0.scheduling.analysis.ready);
  await page.evaluate(() => {
    const a = window.e0.scheduling.analysis; a.watchdog = 10000;
    a.submit({ kind: 'analysis-probe', documentEpoch: 2, revision: 4 });
  });
  await page.waitForFunction(() => window.e0.scheduling.analysisEvents.some(e => e.kind === 'analysis-probe' && e.status === 'ok'));
  const result = await page.evaluate(() => window.e0.scheduling.snapshot());
  assert.equal(result.analysisStats.timeouts, 1); assert.equal(result.analysisStats.restarts, 1);
  near(result.analysisEvents.at(-1).result.derivative, 4);
  const percentile = (values, p) => [...values].sort((a,b) => a-b)[Math.ceil(values.length*p)-1];
  const frames = during.frames.filter(f => f.revision > 0);
  const summary = { edits, acceptedFrames: frames.length, computeStats: result.computeStats, analysisStats: result.analysisStats,
    analysisIterations: complete.analysisEvents.at(-1).iterations, analysisElapsed: complete.analysisEvents.at(-1).elapsed,
    inputToRafP50: percentile(during.paintLatencies,.5), inputToRafP95: percentile(during.paintLatencies,.95),
    inputToFrameP50: percentile(frames.map(f => f.publishedAt-f.inputAt),.5), inputToFrameP95: percentile(frames.map(f => f.publishedAt-f.inputAt),.95), cancelMs };
  await page.evaluate(() => window.e0.scheduling.dispose());
  return summary;
}
