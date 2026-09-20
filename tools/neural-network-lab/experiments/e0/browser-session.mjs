import { chromium } from 'playwright';
import { serveExperiment } from './serve.mjs';

// Один власник сервера й браузера: launch теж усередині try/finally.
export async function withBrowser(run, {
  build, serve = serveExperiment, launch = options => chromium.launch(options), timeout = 90000
} = {}) {
  const server = await serve(build);
  let browser, timer, closing;
  const close = () => closing ??= (async () => {
    try { await browser?.close(); }
    finally { await server.close(); }
  })();
  try {
    browser = await launch({
      executablePath: process.env.E0_CHROMIUM || '/opt/google/chrome/chrome',
      headless: true,
      timeout: 15000
    });
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`browser-check-timeout: ${timeout} ms`)), timeout);
    });
    // page.evaluate не має власного timeout: дедлайн закриває browser, а не лишає завислий скрипт.
    return await Promise.race([run({ browser, server }), deadline]);
  } finally {
    clearTimeout(timer);
    await close();
  }
}
