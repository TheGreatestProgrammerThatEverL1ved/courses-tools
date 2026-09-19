import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

export async function checkPlot(page, context) {
  await page.evaluate(() => window.e0.plotReady);
  await mkdir(new URL('./artifacts/', import.meta.url), { recursive: true });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Tracing.start', { categories: 'devtools.timeline,v8,blink.user_timing', transferMode: 'ReturnAsStream' });
  const times = await page.evaluate(async () => {
    const times = [];
    for (let i = 0; i < 35; i++) {
      await new Promise(requestAnimationFrame);
      const t = performance.now();
      window.e0.plot.update();
      if (i >= 5) times.push(performance.now() - t);
    }
    return times;
  });
  const before = await page.evaluate(() => window.e0.plot.snapshot());
  assert.equal(before.curves, 20);
  assert.equal(before.segments, 24);
  assert.equal(before.vertices, 24600);
  assert.deepEqual(before.samplerCalls, []);
  for (const curve of before.paths) {
    assert.equal(curve.dataCount, 1025);
    assert.ok(curve.d.length > 100);
    assert.ok(['#b42318', '#175cd3', '#067647', '#9333b8'].includes(curve.color));
    if (curve.name === '1/x') assert.ok(curve.firstX * curve.lastX > 0);
    if (curve.name === 'sqrt(x)') assert.ok(curve.firstX >= 0);
    if (curve.name === 'tan(x)') for (const pole of [-Math.PI / 2, Math.PI / 2]) assert.ok(!(curve.firstX < pole && curve.lastX > pole));
  }
  // Справжній pointer drag на SVG-точці.
  await page.locator('#board').scrollIntoViewIfNeeded();
  const box = await page.locator('#board').boundingBox();
  const point = await page.evaluate(() => window.e0.plot.screenPoint());
  await page.mouse.move(box.x + point.x, box.y + point.y);
  await page.mouse.down(); await page.mouse.move(box.x + point.x + 45, box.y + point.y - 15, { steps: 8 }); await page.mouse.up();
  const moved = await page.evaluate(() => window.e0.plot.pointValue());
  assert.ok(Math.abs(moved.x - 2) > .1);
  // Реальні pan і wheel; не тільки виклик API board.
  const panBefore = await page.evaluate(() => window.e0.plot.board.getBoundingBox());
  await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down();
  await page.mouse.move(box.x + 50, box.y + 40, { steps: 6 }); await page.mouse.up();
  await page.mouse.wheel(0, -300);
  await page.waitForFunction(previous => JSON.stringify(window.e0.plot.board.getBoundingBox()) !== JSON.stringify(previous), panBefore);
  await page.locator('#log').click();
  const log = await page.evaluate(() => ({ value: window.e0.plot.pointValue(), screen: window.e0.plot.screenPoint(), snapshot: window.e0.plot.snapshot() }));
  assert.equal(log.value.x, 10);
  const logBox = await page.locator('#board').boundingBox();
  await page.mouse.move(logBox.x + log.screen.x, logBox.y + log.screen.y); await page.mouse.down();
  await page.mouse.move(logBox.x + log.screen.x + 30, logBox.y + log.screen.y, { steps: 4 }); await page.mouse.up();
  assert.ok((await page.evaluate(() => window.e0.plot.pointValue())).x > 10);
  await page.screenshot({ path: new URL('./artifacts/r2-log.png', import.meta.url).pathname, fullPage: true });
  await page.locator('#polar').click();
  assert.ok(await page.evaluate(() => Math.abs(window.e0.plot.board.unitX - window.e0.plot.board.unitY) < 1e-8), 'Кола полярної сітки мають однаковий масштаб осей');
  await page.screenshot({ path: new URL('./artifacts/r2-polar.png', import.meta.url).pathname, fullPage: true });
  await page.locator('#cartesian').click();
  const exported = await page.evaluate(async () => {
    const svg = window.e0.plot.svg(), png = await window.e0.plot.png();
    const image = new Image(); image.src = png; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
    let colored = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 128 && Math.max(pixels[i], pixels[i+1], pixels[i+2]) - Math.min(pixels[i], pixels[i+1], pixels[i+2]) > 70) colored++;
    return { svg, png, width: image.width, height: image.height, colored };
  });
  assert.equal(exported.width, 900); assert.equal(exported.height, 420); assert.ok(exported.colored > 1000);
  const svgText = exported.svg.includes(';base64,') ? Buffer.from(exported.svg.split(',')[1], 'base64').toString() : decodeURIComponent(exported.svg.split(',')[1]);
  assert.match(svgText, /<svg/); assert.match(svgText, /#b42318/);
  await writeFile(new URL('./artifacts/r2.svg', import.meta.url), svgText);
  await writeFile(new URL('./artifacts/r2.png', import.meta.url), Buffer.from(exported.png.split(',')[1], 'base64'));
  const completion = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.end');
  const { stream } = await completion;
  let trace = '';
  for (;;) { const chunk = await cdp.send('IO.read', { handle: stream }); trace += chunk.data; if (chunk.eof) break; }
  await cdp.send('IO.close', { handle: stream });
  await writeFile(new URL('./artifacts/r2-trace.json', import.meta.url), trace);
  const events = JSON.parse(trace).traceEvents;
  const main = events.find(e => e.name === 'thread_name' && e.args.name === 'CrRendererMain');
  assert.ok(main, 'Main thread trace recorded');
  const tasks = events.filter(e => e.tid === main.tid && e.pid === main.pid && e.dur > 0);
  assert.ok(tasks.length > 0);
  const after = await page.evaluate(() => window.e0.plot.snapshot());
  assert.deepEqual(after.samplerCalls, []);
  times.sort((a, b) => a - b);
  return { ...after, paths: after.paths.map(({ d, ...p }) => ({ ...p, pathBytes: d.length })), updateP50: times[14], updateP95: times[28],
    updateSamples: times, traceEvents: tasks.length, maxTracedEventMs: Math.max(...tasks.map(e => e.dur)) / 1000, pngColoredPixels: exported.colored };
}
