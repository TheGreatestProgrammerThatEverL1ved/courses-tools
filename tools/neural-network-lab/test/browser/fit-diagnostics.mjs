import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Injected only into h's fixture build. Production sources/bundle have no hook.
// Exact anchors fail the build if the observed implementation changes.
export function fitDiagnosticsPlugin() {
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
    } else if (id.endsWith('/src/plot/session.ts')) {
      source = replace(source, '  return {\n    canFitCurve:', `
  ${trace}?.register(() => {
    const snapshot = store.getSnapshot(), computation = scheduler.getSnapshot();
    return { disposed, target: target(), wanted, framePending: frame !== undefined,
      extent: { width, height }, actualExtent: fitOptions?.readExtent(),
      history: snapshot.history, visible: snapshot.document.expressionVisible,
      display: lastDisplay && { phase: lastDisplay.phase, viewport: lastDisplay.viewport },
      accepted: acceptedCurve && { key: acceptedCurve.key, publication: ${trace}.summary(acceptedCurve.publication),
        samePublication: computation.phase === 'current' && computation.publication === acceptedCurve.publication },
      interactive: ${trace}.summary(computation), fit: curveFit.getTestDiagnostics() };
  });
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
}

let failureSequence = 0;
const destinations = new WeakMap();
export function fitDiagnosticDestination(page, artifacts) {
  const transport = [];
  destinations.set(page, { artifacts, transport });
  page.on('requestfailed', request => {
    transport.push({ url: request.url(), failure: request.failure(), observedAt: Date.now() });
    if (transport.length > 16) transport.shift();
  });
}

// One read after the ORIGINAL failure; always rethrow that very same error.
export async function preserveFitFailure(page, stage, error, write = writeFile) {
  try {
    const diagnostic = await page.evaluate(() => window.__fitTrace?.read());
    const destination = destinations.get(page);
    if (destination) await write(join(destination.artifacts, `fit-wait-failure-${++failureSequence}.json`),
      JSON.stringify({ stage, error: { message: error.message, stack: error.stack },
        diagnostic, transport: destination.transport.slice() }, null, 2));
  } catch { /* Collection/transport/filesystem failure cannot replace the wait error. */ }
  throw error;
}

export async function diagnosed(page, stage, action) {
  try { return await action(); }
  catch (error) { return preserveFitFailure(page, stage, error); }
}

export async function fitScreenshot(page, options) {
  await page.evaluate(path => window.__fitTrace.record('screenshot-start', { path }), options.path);
  await diagnosed(page, `screenshot ${options.path}`, () => page.screenshot(options));
  await page.evaluate(path => window.__fitTrace.record('screenshot-end', { path }), options.path);
}
