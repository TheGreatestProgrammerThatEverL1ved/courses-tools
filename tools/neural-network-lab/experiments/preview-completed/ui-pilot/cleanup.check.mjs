import assert from 'node:assert/strict';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withPilot } from './runner.mjs';

const artifacts = await mkdtemp(join(tmpdir(), 'g2-cleanup-records-'));
try {
  let captured;
  const original = new Error('intentional browser startup failure');
  await assert.rejects(withPilot(() => assert.fail('run after failed launch'), {
    artifacts, onHarness: h => { captured = h; }, launch: async () => { throw original; },
  }), error => error === original);
  assert.equal(captured.server.listening, false);
  await assert.rejects(access(captured.temporary), {code: 'ENOENT'});
  await assert.rejects(fetch(captured.origin));
  await withPilot(async ({harness, browser}) => {
    captured = harness;
    const page = await browser.newPage();
    await page.goto(harness.origin);
    await page.locator('#g1r-mode').waitFor();
  }, {artifacts});
  assert.equal(captured.server.listening, false);
  await assert.rejects(access(captured.temporary), {code: 'ENOENT'});
  await assert.rejects(fetch(captured.origin));
  console.log(JSON.stringify({startupFailure: true, originalError: true, successfulRun: true, closed: true, removed: true}));
} finally { await rm(artifacts, {recursive: true, force: true}); }
