import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { withBrowser } from './browser-session.mjs';
import { artifact, prepareArtifacts } from './artifacts.mjs';
import { fixture } from './portable-fixture.mjs';
import { png } from './png-fixture.mjs';
import { limits } from './persistence.mjs';

const demo = JSON.stringify(await fixture(png()));
const results = [];
await prepareArtifacts();
await withBrowser(async ({ browser, server }) => {
  async function scenario(name, run, { startupFailure = false, main = false } = {}) {
    const context = await browser.newContext();
    try {
      await context.addInitScript(() => {
        const BrowserWorker = window.Worker;
        window.testWorkers = [];
        window.holdRequests = false;
        window.heldRequests = [];
        window.Worker = class extends BrowserWorker {
          constructor(...args) { super(...args); window.testWorkers.push(this); }
          postMessage(...args) {
            if (window.holdRequests) window.heldRequests.push({ worker: this, data: args[0] });
            else super.postMessage(...args);
          }
        };
      });
      if (startupFailure) await context.route('**/assets/*.worker-*.js', route => route.abort());
      const page = await context.newPage(), errors = [];
      page.setDefaultTimeout(10000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`${server.url}/${main ? '' : 'portability.html'}`);
      await page.waitForFunction(isMain => isMain ? !!window.e0 : !!window.portability, main);
      await run(page);
      assert.deepEqual(errors, [], name);
      results.push(name);
    } finally {
      await context.close();
    }
  }

  for (const main of [false, true]) {
    await scenario(`startup failure: ${main ? 'main' : 'portability'}`, async page => {
      const error = await page.evaluate(async isMain => {
        try { await (isMain ? window.e0.ready : window.portability.ready); return null; }
        catch (error) { return error.message; }
      }, main);
      assert.ok(error);
      await page.waitForFunction(() => document.querySelector('#status').textContent.includes('worker-'));
    }, { startupFailure: true, main });
  }

  for (const event of ['error', 'messageerror']) {
    await scenario(`in-flight ${event}`, async page => {
      await page.evaluate(() => window.portability.ready);
      const result = await page.evaluate(async ({ demo, event }) => {
        window.holdRequests = true;
        const job = window.portability.importFile(new File([demo], 'demo.json'));
        await Promise.resolve();
        const before = window.portability.snapshot();
        window.testWorkers[0].dispatchEvent(event === 'error'
          ? new ErrorEvent('error', { message: 'injected-worker-error', cancelable: true })
          : new MessageEvent('messageerror'));
        try { await job; return { unexpected: true }; }
        catch (error) { return { error: error.message, before, after: window.portability.snapshot() }; }
      }, { demo, event });
      assert.equal(result.before.pending, 1);
      assert.match(result.error, /worker-/);
      assert.equal(result.after.pending, 0);
      assert.equal(result.after.counters.workers, 0);
      assert.equal(result.after.current, null);
    });
  }

  await scenario('dispose while image decoding', async page => {
    await page.evaluate(() => window.portability.ready);
    await page.evaluate(demo => {
      const decode = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = async function () {
        await decode.call(this);
        return new Promise(resolve => { window.releaseImage = resolve; });
      };
      window.importResult = window.portability.importFile(new File([demo], 'demo.json'))
        .then(() => 'unexpected-success', error => error.message);
    }, demo);
    await page.waitForFunction(() => !!window.releaseImage);
    assert.equal((await page.evaluate(() => window.portability.snapshot())).counters.liveURLs, 1);
    await page.evaluate(() => window.portability.dispose());
    assert.match(await page.evaluate(() => window.importResult), /disposed/);
    await page.evaluate(() => window.releaseImage());
    const state = await page.evaluate(() => window.portability.snapshot());
    assert.equal(state.current, null);
    assert.equal(state.epoch, 0);
    assert.equal(state.counters.liveURLs, 0);
    assert.equal(state.pending, 0);
    await page.evaluate(() => window.portability.dispose());
  });

  await scenario('stale image completion preserves the new import and status', async page => {
    await page.evaluate(() => window.portability.ready);
    await page.evaluate(demo => {
      const decode = HTMLImageElement.prototype.decode;
      let first = true;
      HTMLImageElement.prototype.decode = async function () {
        await decode.call(this);
        if (first) { first = false; await new Promise(resolve => { window.releaseImage = resolve; }); }
      };
      window.oldImport = window.portability.importFile(new File([demo], 'old.json'))
        .then(() => 'unexpected-success', error => error.message);
    }, demo);
    await page.waitForFunction(() => !!window.releaseImage);
    await page.evaluate(demo => window.portability.importFile(new File([demo], 'new.json')), demo);
    await page.evaluate(() => window.releaseImage());
    assert.equal(await page.evaluate(() => window.oldImport), 'stale-import');
    assert.equal(await page.locator('#status').textContent(), 'Імпортовано');
    const state = await page.evaluate(() => window.portability.snapshot());
    assert.equal(state.epoch, 1);
    assert.equal(state.counters.liveURLs, 1);
    await page.locator('#weight').fill('');
    assert.equal(await page.evaluate(() => window.portability.snapshot().current.document.network.parameters[0].value), 5);
    assert.equal(await page.locator('#status').textContent(), 'Некоректна вага');
    await page.evaluate(() => window.portability.dispose());
  });

  for (const selection of ['oversized', 'null', 'undefined']) {
    await scenario(`pending import after ${selection} selection`, async page => {
      await page.evaluate(() => window.portability.ready);
      await page.evaluate(async demo => {
        const current = JSON.parse(demo);
        current.metadata.title = 'Документ C';
        await window.portability.importFile(new File([JSON.stringify(current)], 'C.json'));
      }, demo);
      const before = await page.evaluate(() => window.portability.snapshot());
      const currentURL = await page.locator('#images img').getAttribute('src');
      await page.evaluate(demo => {
        const decode = HTMLImageElement.prototype.decode;
        HTMLImageElement.prototype.decode = async function () {
          await decode.call(this);
          await new Promise(resolve => { window.releaseImage = resolve; });
        };
        const candidate = JSON.parse(demo);
        candidate.metadata.title = 'Документ A';
        window.pendingImport = window.portability.importFile(new File([JSON.stringify(candidate)], 'A.json'))
          .then(() => 'imported', error => error.message);
      }, demo);
      await page.waitForFunction(() => !!window.releaseImage);
      const decoding = await page.evaluate(() => window.portability.snapshot());
      assert.equal(decoding.counters.liveURLs, before.counters.liveURLs + 1);

      const attempt = await page.evaluate(async ({ selection, fileLimit }) => {
        // Після decode A більше немає RPC; новий файл не має потрапити у Worker.
        window.holdRequests = true;
        let file, reads = 0;
        if (selection === 'oversized') {
          file = new File([new Uint8Array(fileLimit + 1)], 'B.json');
          for (const method of ['text', 'arrayBuffer', 'stream', 'slice']) {
            file[method] = () => { reads++; throw new Error('unexpected-file-read'); };
          }
        } else if (selection === 'null') file = null;
        let result;
        try { result = await window.portability.importFile(file); }
        catch (error) { result = error.message; }
        return { result, reads, sent: window.heldRequests.length,
          status: document.querySelector('#status').textContent, state: window.portability.snapshot() };
      }, { selection, fileLimit: limits.file });
      assert.equal(attempt.reads, 0);
      assert.equal(attempt.sent, 0);
      assert.deepEqual(attempt.state, decoding);
      if (selection === 'oversized') {
        assert.equal(attempt.result, 'file:size');
        assert.equal(attempt.status, 'file:size');
      } else {
        assert.deepEqual(attempt.result, { cancelled: true });
        assert.equal(attempt.status, 'Перевірка');
      }

      await page.evaluate(() => window.releaseImage());
      const outcome = await page.evaluate(() => window.pendingImport);
      const after = await page.evaluate(() => window.portability.snapshot());
      if (selection === 'oversized') {
        assert.equal(outcome, 'stale-import');
        assert.deepEqual(after, { ...before, counters: { ...before.counters,
          created: before.counters.created + 1, revoked: before.counters.revoked + 1 } });
        assert.equal(await page.locator('#status').textContent(), 'file:size');
        assert.equal(await page.locator('#images img').getAttribute('src'), currentURL);
        assert.equal(await page.evaluate(async url => (await fetch(url)).ok, currentURL), true);
      } else {
        assert.equal(outcome, 'imported');
        assert.equal(after.current.metadata.title, 'Документ A');
        assert.equal(after.epoch, before.epoch + 1);
        assert.equal(after.counters.commits, before.counters.commits + 1);
        assert.equal(after.counters.liveURLs, before.counters.liveURLs);
        assert.equal(await page.locator('#status').textContent(), 'Імпортовано');
      }
      await page.evaluate(() => window.portability.dispose());
    });
  }

  await scenario('image decode deadline leaves no candidate resources', async page => {
    await page.evaluate(() => window.portability.ready);
    const result = await page.evaluate(async demo => {
      HTMLImageElement.prototype.decode = () => new Promise(() => {});
      try { await window.portability.importFile(new File([demo], 'demo.json')); return null; }
      catch (error) { return { error: error.message, state: window.portability.snapshot() }; }
    }, demo);
    assert.equal(result.error, 'image-decode-timeout');
    assert.equal(result.state.current, null);
    assert.equal(result.state.counters.liveURLs, 0);
    assert.equal(result.state.pending, 0);
    await page.evaluate(() => window.portability.dispose());
  });

  await scenario('main publishes only the latest parse, including local errors', async page => {
    await page.evaluate(() => window.e0.plotReady);
    await page.evaluate(() => { window.holdRequests = true; window.e0.field.value = '1'; });
    await page.locator('#parse').click();
    await page.evaluate(() => { window.e0.field.value = '2'; });
    await page.locator('#parse').click();
    await page.waitForFunction(() => window.heldRequests.length === 2);
    await page.evaluate(() => {
      const [first, second] = window.heldRequests;
      second.worker.dispatchEvent(new MessageEvent('message', { data: { ...second.data, value: 2 } }));
      first.worker.dispatchEvent(new MessageEvent('message', { data: { ...first.data, value: 1 } }));
    });
    await page.waitForFunction(() => JSON.parse(document.querySelector('#result').textContent).value === 2);
    await page.locator('#parse').click();
    await page.waitForFunction(() => window.heldRequests.length === 3);
    await page.evaluate(() => {
      const third = window.heldRequests[2];
      third.worker.dispatchEvent(new MessageEvent('message', { data: { ...third.data, error: 'local-parse-error' } }));
    });
    await page.waitForFunction(() => document.querySelector('#status').textContent === 'local-parse-error');
    assert.equal(JSON.parse(await page.locator('#result').textContent()).value, 2);
    await page.evaluate(() => window.e0.dispose());
  }, { main: true });

  await scenario('main dispose rejects pending RPC and frees plot', async page => {
    await page.evaluate(() => window.e0.plotReady);
    const outcome = await page.evaluate(async () => {
      window.holdRequests = true;
      const job = window.e0.request({ kind: 'probe' }).then(() => 'unexpected-success', error => error.message);
      await Promise.resolve();
      await window.e0.dispose();
      await window.e0.dispose();
      return { error: await job, plotNodes: document.querySelector('#board').childElementCount };
    });
    assert.match(outcome.error, /disposed/);
    assert.equal(outcome.plotNodes, 0);
  }, { main: true });
});
await writeFile(artifact('lifecycle-browser.json'), JSON.stringify({ results }, null, 2));
console.log(`Lifecycle browser PASS: ${results.length} scenarios`);
