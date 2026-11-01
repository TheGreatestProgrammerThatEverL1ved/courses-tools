import { writeFile } from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

// Injected only into h/g fixture builds. Production sources/bundle have no hook.
// Exact anchors fail the build if the observed implementation changes.
export function fitDiagnosticsPlugin({ readiness = false } = {}) {
  const replace = (source, anchor, addition) => {
    if (source.split(anchor).length !== 2) throw new Error(`Fit diagnostic anchor changed: ${anchor}`);
    return source.replace(anchor, addition + anchor);
  };
  const trace = '(globalThis as any).__fitTrace';
  return { name: 'read-only-fit-diagnostics', enforce: 'pre', transform(source, id) {
    if (id.endsWith('/src/plot/curve-fit-command.ts')) {
      source = replace(source, '    getSnapshot: () => state,', `
    getTestDiagnostics() {
      const current = getTarget();
      return { disposed, state: ${trace}.summary(state),
        pending: pending && { intentId: pending.intentId, key: pending.target.key,
          versions: pending.target.versions, snapshot: pending.target.snapshot,
          publication: ${trace}.summary(pending.target.publication),
          sameKey: current?.key === pending.target.key,
          samePublication: current?.publication === pending.target.publication },
        lane: lane?.getTestDiagnostics() };
    },
`);
      source = replace(source, '    state = completion;', `    ${trace}?.record('command', ${trace}.summary(completion));\n`);
      source = replace(source, '      pending = intent;', `
      ${trace}?.record('intent-captured', { intentId, key: target.key, versions: target.versions,
        snapshot: target.snapshot, publication: ${trace}.summary(target.publication) });
`);
      source = replace(source, '    const old = pending;', `
    ${trace}?.before('command-cancel', { pending: pending?.intentId });
`);
      source = replace(source, '      const cancelled = cancel();', `
      ${trace}?.before('command-restart');
`);
    } else if (id.endsWith('/src/plot/session.ts')) {
      if (readiness && !source.includes(`    if (disposed || viewportLock.getSnapshot() || snapshot.history.transactionActive || !snapshot.document.expressionVisible
      || !acceptedCurve || acceptedCurve.key !== current.key || !isViewport(current.viewport)
      || extent.width !== width || extent.height !== height
      || computation.phase !== 'current' || computation.publication !== acceptedCurve.publication) return undefined;`))
        throw new Error('Fit readiness diagnostic guard changed');
      source = replace(source, '  return {\n    viewportLock,', `
  ${trace}?.register(() => {
    const snapshot = store.getSnapshot(), computation = scheduler.getSnapshot();
${readiness ? `    const current = target(), fit = curveFit.getTestDiagnostics(), actual = fitOptions?.readExtent();
    const checks = { fitOptionsPresent: !!fitOptions, sessionLive: !disposed, commandLive: !fit.disposed, noPendingFit: !fit.pending,
      navigationUnlocked: !viewportLock.getSnapshot(), noTransaction: !snapshot.history.transactionActive, visible: snapshot.document.expressionVisible,
      acceptedCurve: !!acceptedCurve, acceptedKey: acceptedCurve?.key === current.key,
      viewportValid: isViewport(current.viewport), extentMatches: actual?.width === width && actual?.height === height,
      publicationCurrent: computation.phase === 'current',
      acceptedPublication: computation.phase === 'current' && !!acceptedCurve && computation.publication === acceptedCurve.publication };
    const describe = (p: any) => p && ({ sessionId: p.sessionId, metadata: p.metadata, result: p.result,
      geometry: p.geometry && { viewport: p.geometry.viewport, curves: p.geometry.curves.slice(0, 8).map((c: any) => ({
        id: c.id, source: c.source, result: !c.result.ok || 'kind' in c.result.value ? c.result : {
          ok: true, value: { status: c.result.value.status, stats: c.result.value.stats,
            diagnostics: c.result.value.diagnostics.slice(0, 16), gapCount: c.result.value.gaps.length,
            gaps: c.result.value.gaps.slice(0, 16), segmentCount: c.result.value.segments.length } } })) } });
    const acceptedTarget = currentCurve();
` : ''}
    return { disposed, locked: viewportLock.getSnapshot(), target: target(), wanted, framePending: frame !== undefined,
      extent: { width, height }, actualExtent: fitOptions?.readExtent(),
      history: snapshot.history, visible: snapshot.document.expressionVisible,
      display: lastDisplay && { phase: lastDisplay.phase, viewport: lastDisplay.viewport${readiness ? ', message: lastDisplay.message' : ''} },
      accepted: acceptedCurve && { key: acceptedCurve.key, publication: ${trace}.summary(acceptedCurve.publication),
        samePublication: computation.phase === 'current' && computation.publication === acceptedCurve.publication },
      interactive: ${trace}.summary(computation), fit: curveFit.getTestDiagnostics()${readiness ? `,
      readiness: { canFit: curveFit.canFit(), checks, blockedBy: Object.keys(checks).filter(k => !(checks as any)[k]),
        acceptedTarget: acceptedTarget && { key: acceptedTarget.key, versions: acceptedTarget.versions,
          snapshot: acceptedTarget.snapshot, publication: describe(acceptedTarget.publication) },
        acceptedPublication: describe(acceptedCurve?.publication),
        interactive: { phase: computation.phase, ...('failure' in computation ? { failure: computation.failure } : {}),
          ...('recovery' in computation ? { recovery: computation.recovery } : {}),
          publication: 'publication' in computation ? describe(computation.publication) : undefined,
          previous: 'previous' in computation ? describe(computation.previous) : undefined } }` : ''} };
  });
`);
      source = replace(source, '    acceptedCurve = { key, publication };', `
    ${trace}?.before('accepted-publication-set', { key, publication: ${trace}.summary(publication),
      previous: ${trace}.summary(acceptedCurve?.publication) });
`);
      source = replace(source, '    acceptedCurve = undefined;\n    if (frame !== undefined)', `
    ${trace}?.before('accepted-publication-clear', { reason: 'refresh', current, previous: ${trace}.summary(acceptedCurve?.publication) });
`);
      source = replace(source, '      revoke();\n      scheduler.restart();', `
      ${trace}?.before('accepted-publication-clear', { reason: 'retry', previous: ${trace}.summary(acceptedCurve?.publication) });
`);
      source = replace(source, '    if (fenceAcceptance) ++acceptanceGeneration;', `
    ${trace}?.before('accepted-publication-clear', { reason: 'revoke', fenceAcceptance, previous: ${trace}.summary(acceptedCurve?.publication) });
`);
      source = replace(source, '      const generation = ++refreshGeneration;', `
      ${trace}?.before('session-retry');
`);
      const resize = '    resize(w: number, h: number) {';
      if (source.split(resize).length !== 2) throw new Error('Fit diagnostic resize anchor changed');
      source = source.replace(resize, `${resize}
      ${trace}?.before('session-resize', { previous: { width, height }, measured: { width: w, height: h },
        actual: fitOptions?.readExtent(), next: { width: Math.floor(w), height: Math.floor(h) } });
`);
    } else if (id.endsWith('/src/plot/PlotPanel.tsx')) {
      source = replace(source, '      pan.cancel();', `
      (globalThis as any).__fitTrace?.before('resize-observer', { entries: entries.map(e => ({
        width: e.contentRect.width, height: e.contentRect.height })), actual: extent() });
`);
    } else if (id.endsWith('/src/workers/fit-scheduler.ts')) {
      source = replace(source, '    getSnapshot: (): FitSchedulerState => state,', `
    getTestDiagnostics: () => ({ state: ${trace}.summary(state), failed, disposed, restarts,
      session: session && { id: session.id, ready: session.ready },
      active: active && { request: ${trace}.summary(active.request), settled: active.job.settled,
        cancelRequested: active.cancelRequested },
      pending: pending?.metadata, target: target && { ...target.metadata, settled: target.settled },
      timerArmed: timer !== undefined, timerGeneration }),
`);
      source = replace(source, '    state = freezeWire(next);', `    ${trace}?.record('scheduler', ${trace}.summary(next));\n`);
      source = replace(source, "    if (disposed || failed) return;\n    const failure =", `
    ${trace}?.before('fit-fail', { code });
`);
      source = replace(source, "    finish(active?.job, status); finish(pending, status);", `
    ${trace}?.before('fit-clear', { reason: status, active: active && ${trace}.summary(active.request) });
`);
    } else if (id.endsWith('/src/workers/scheduler.ts')) {
      source = replace(source, "    if (disposed || failed) return;\n    const failure:", `
    ${trace}?.before('interactive-fail', { code });
`);
      source = replace(source, '    finish(active, status); finish(pending, status);', `
    ${trace}?.before('interactive-clear', { reason: status, session: session?.id, active: active?.metadata });
`);
      source = replace(source, '    state = freezeWire(next);', `    ${trace}?.record('interactive-state', ${trace}.summary(next));\n`);
    } else return;
    return source;
  } };
}

// Browser-side bounded log; every timestamp uses the same monotonic clock.
// No timers, state changes, message delivery, cancellation or retry in readers.
export function installFitTrace() {
  const events = [], sessions = [];
  const summary = value => {
    if (!value) return value;
    const keys = ['type', 'phase', 'status', 'intentId', 'requestId', 'sessionId',
      'documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision', 'reason'];
    const out = Object.fromEntries(keys.filter(k => k in value).map(k => [k, value[k]]));
    for (const k of ['failure', 'recovery', 'metadata']) if (value[k]) out[k] = { ...value[k] };
    if (value.publication) out.publication = summary(value.publication);
    if (value.snapshot) out.snapshot = value.snapshot;
    if (value.result) out.result = summary(value.result);
    if (value.outcome) out.outcome = summary(value.outcome);
    return out;
  };
  window.__fitTrace = {
    summary,
    before(event, data) {
      this.record(event, { ...data, stack: new Error(event).stack?.split('\n').slice(1, 9).join('\n'),
        session: sessions.at(-1)?.() });
    },
    register(read) { sessions.push(read); if (sessions.length > 4) sessions.shift(); },
    record(event, data) { events.push({ at: performance.now(), event, data }); if (events.length > 256) events.shift(); },
    read() {
      const rect = document.querySelector('.plot-surface')?.getBoundingClientRect();
      return { at: performance.now(), ui: { fit: document.querySelector('.plot-curve-fit')?.dataset.status,
        text: document.querySelector('.plot-curve-fit')?.textContent, phase: document.querySelector('.plot-panel')?.dataset.phase,
        source: document.querySelector('math-field')?.value, extent: rect && { width: rect.width, height: rect.height } },
      sessions: sessions.map(read => read()), held: window.__fitWire?.held.map(f => f.metadata),
      workers: window.__fitWire?.records, events: events.slice() };
    },
  };
  addEventListener('error', e => window.__fitTrace.record('page-error', { message: e.message }));
  addEventListener('unhandledrejection', e => window.__fitTrace.record('unhandled-rejection', { message: String(e.reason) }));
  const browserEvent = event => {
    const rect = document.querySelector('.plot-board')?.getBoundingClientRect();
    window.__fitTrace.record(`browser-${event.type}`, { width: innerWidth, height: innerHeight,
      visibility: document.visibilityState, board: rect && { width: rect.width, height: rect.height },
      visualViewport: window.visualViewport && { width: window.visualViewport.width, height: window.visualViewport.height } });
  };
  for (const type of ['resize', 'pageshow', 'pagehide']) addEventListener(type, browserEvent);
  document.addEventListener('visibilitychange', browserEvent);
  window.visualViewport?.addEventListener('resize', browserEvent);
}

export const FIT_DIAGNOSTIC_TIMEOUT_MS = 1000;
let failureSequence = 0;
const destinations = new WeakMap();
// Node-side evidence survives a renderer crash. CDP exposes process IDs and
// target IDs separately, but no supported page -> renderer PID association.
export async function fitBrowserDiagnostics(browser, artifacts, suite) {
  const file = join(artifacts, 'fit-browser-lifecycle.jsonl');
  const pages = new WeakMap();
  let pageSequence = 0, shotSequence = 0, session;
  const record = (event, data = {}) => {
    try { appendFileSync(file, JSON.stringify({ utc: new Date().toISOString(), at: performance.now(),
      nodePid: process.pid, suite, event, ...data }) + '\n'); }
    catch (error) { console.error('Fit lifecycle evidence unavailable:', error.message); }
  };
  browser.on('disconnected', () => record('browser-disconnected'));
  try { session = await browser.newBrowserCDPSession(); }
  catch (error) { record('browser-cdp-unavailable', { error: error.message }); }
  const query = async (method, params) => {
    try { return await session.send(method, params); }
    catch (error) { return { unavailable: error.message }; }
  };
  const [version, commandLine, processes] = await Promise.all([
    query('Browser.getVersion'), query('Browser.getBrowserCommandLine'), query('SystemInfo.getProcessInfo'),
  ]);
  record('browser-identity', { version, commandLine, processes, rendererPidMapping: 'unavailable' });
  return {
    observe(page, test) {
      const context = { pageId: ++pageSequence, test, viewport: page.viewportSize(), url: page.url() };
      pages.set(page, context);
      record('page-observed', context);
      // Do not query the page after crash/disconnect. Keep the last persisted step.
      page.on('crash', () => record('page-crash', context));
      page.on('close', () => record('page-close', context));
    },
    async beforeScreenshot(page, path) {
      const context = pages.get(page);
      if (!context) return;
      const number = ++shotSequence, saved = join(artifacts, `fit-screenshot-${number}-before.json`);
      Object.assign(context, { step: path, viewport: page.viewportSize(), url: page.url(), beforeFile: saved });
      record('screenshot-start', context);
      let expired = false, timer;
      const controller = new AbortController();
      try {
        await Promise.race([
          (async () => {
            const [state, processes, target] = await Promise.all([
              page.evaluate(() => ({ theme: document.documentElement.dataset.theme,
                viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
                active: { tag: document.activeElement?.tagName, className: document.activeElement?.className },
                diagnostic: window.__fitTrace?.read() })),
              query('SystemInfo.getProcessInfo'),
              (async () => {
                let targetSession;
                try { targetSession = await page.context().newCDPSession(page); return await targetSession.send('Target.getTargetInfo'); }
                catch (error) { return { unavailable: error.message }; }
                finally { await targetSession?.detach().catch(() => {}); }
              })(),
            ]);
            if (expired) return;
            context.targetId = target?.targetInfo?.targetId;
            await writeFile(saved, JSON.stringify({ ...context, state, processes, target,
              rendererPid: null, rendererPidMapping: 'unavailable: no CDP target/process association' }, null, 2), { signal: controller.signal });
            if (!expired) record('screenshot-state-saved', context);
          })(),
          new Promise(resolve => { timer = setTimeout(() => { expired = true; controller.abort();
            record('screenshot-state-deadline', context); resolve(); }, FIT_DIAGNOSTIC_TIMEOUT_MS); }),
        ]);
      } catch (error) { record('screenshot-state-unavailable', { ...context, error: error.message }); }
      finally { expired = true; controller.abort(); clearTimeout(timer); }
    },
    screenshotOutcome(page, outcome) { record(`screenshot-${outcome}`, pages.get(page)); },
  };
}

export function fitDiagnosticDestination(page, artifacts, { lifecycle, test } = {}) {
  const transport = [];
  destinations.set(page, { artifacts, transport, lifecycle });
  lifecycle?.observe(page, test);
  page.on('requestfailed', request => {
    transport.push({ url: request.url(), failure: request.failure(), observedAt: Date.now() });
    if (transport.length > 16) transport.shift();
  });
}

// One read after the ORIGINAL failure; always rethrow that very same error.
export async function preserveFitFailure(page, stage, error, write = writeFile) {
  let expired = false, timer;
  const controller = new AbortController();
  try {
    await Promise.race([
      (async () => {
        const diagnostic = await page.evaluate(() => window.__fitTrace?.read());
        if (expired) return;
        const destination = destinations.get(page);
        if (destination) await write(join(destination.artifacts, `fit-wait-failure-${++failureSequence}.json`),
          JSON.stringify({ stage, error: { message: error.message, stack: error.stack },
            diagnostic, transport: destination.transport.slice() }, null, 2), { signal: controller.signal });
      })(),
      new Promise(resolve => { timer = setTimeout(() => { expired = true; controller.abort(); resolve(); }, FIT_DIAGNOSTIC_TIMEOUT_MS); }),
    ]);
  } catch { /* Collection/transport/filesystem failure cannot replace the wait error. */ }
  finally { expired = true; clearTimeout(timer); }
  throw error;
}

export async function diagnosed(page, stage, action) {
  try { return await action(); }
  catch (error) { return preserveFitFailure(page, stage, error); }
}

export async function fitScreenshot(page, options) {
  // Chromium's captureBeyondViewport path temporarily emulates a 1×1 view.
  // The complete graph panel fits the viewport in every h fixture. Capture it
  // through the native element path, which keeps captureBeyondViewport false.
  const panel = page.locator('.panel-graphs');
  const box = await panel.boundingBox(), viewport = page.viewportSize();
  if (!box || !viewport || box.width > viewport.width || box.height > viewport.height)
    throw new Error(`Graph panel does not fit screenshot viewport: ${JSON.stringify({ box, viewport })}`);
  await page.evaluate(path => window.__fitTrace.record('screenshot-start', { path }), options.path);
  const lifecycle = destinations.get(page)?.lifecycle;
  await lifecycle?.beforeScreenshot(page, options.path);
  try {
    await diagnosed(page, `screenshot ${options.path}`, () => panel.screenshot(options));
    lifecycle?.screenshotOutcome(page, 'end');
  } catch (error) { lifecycle?.screenshotOutcome(page, 'failed'); throw error; }
  await page.evaluate(path => window.__fitTrace.record('screenshot-end', { path }), options.path);
}
