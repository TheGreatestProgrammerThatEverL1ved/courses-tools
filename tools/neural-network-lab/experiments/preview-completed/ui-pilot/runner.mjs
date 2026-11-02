import { chromium } from 'playwright';
import { servePilot } from './serve.mjs';

// Own the successful build before attempting browser startup. Cleanup failures
// must neither strand the other resource nor replace the original exception.
export async function withPilot(run, {artifacts, launch = () => chromium.launch({
  executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true,
}), onHarness = () => {}, pilotOptions = {}} = {}) {
  let harness, browser, primary;
  try {
    harness = await servePilot({...pilotOptions, port: 0, artifacts});
    onHarness(harness);
    browser = await launch();
    return await run({harness, browser});
  } catch (error) { primary = error; throw error; }
  finally {
    const closed = await Promise.allSettled([
      Promise.resolve().then(() => browser?.close()),
      Promise.resolve().then(() => harness?.close()),
    ]);
    const errors = closed.filter(r => r.status === 'rejected').map(r => r.reason);
    if (errors.length && !primary) throw new AggregateError(errors, 'pilot cleanup');
    if (errors.length && primary) primary.cleanupErrors = errors;
  }
}
