import { boundedRecorder } from '../../../test/browser/physical-fixture/recorder.ts';
export const modes = ['B','G1-R','G2×2','G2×3'] as const;
export type PilotMode = typeof modes[number];
export const detailed = new URLSearchParams(location.search).get('diagnostics')==='full';
let mode: PilotMode = 'B';
const policies = new Set<any>(), listeners = new Set<(row: any) => void>(), changes = new Set<() => void>();
const trace = boundedRecorder<any>(2000);
let metrics: Record<string, {calls: number; ms: number; maxMs: number}> = {};
export function measured<T>(name: string, run: () => T): T {
  const start=performance.now();
  try {return run();} finally {
    const ms=performance.now()-start,row=metrics[name]??={calls:0,ms:0,maxMs:0};
    row.calls++;row.ms+=ms;row.maxMs=Math.max(row.maxMs,ms);
  }
}
export function emit(event: string, detail: Record<string, unknown> = {}) {
  if(!detailed&&!['accepted','gesture-begin','gesture-finish','committed-finish','policy-fence','mode-change'].includes(event))return;
  const data=detailed?detail:Object.fromEntries(['owner','generation','reason','requestId','viewport','source','status','previous','next'].filter(k=>k in detail).map(k=>[k,detail[k]]));
  const row = { event, at: performance.now(), mode, ...data };
  trace.add(row);for (const listener of listeners) listener(row);
}
export const currentMode = () => mode;
export function notify() { for (const listener of changes) listener(); }
export function register(policy) { policies.add(policy);notify();return () => { policies.delete(policy);notify(); }; }
export const canSwitch = () => [...policies].every(p => p.canSwitch());
export function setMode(next: PilotMode) {
  if (!modes.includes(next) || !canSwitch()) return false;
  if (next === mode) return true;
  const previous = mode;mode = next;
  const states=[...policies].map(p=>p.switchMode());
  emit('mode-change', { previous, next, states });notify();return true;
}
export const pilot = {
  detailed, get mode() { return mode; }, canSwitch, setMode,
  subscribe(listener) { listeners.add(listener);return () => listeners.delete(listener); },
  onChange(listener) { changes.add(listener);return () => changes.delete(listener); },
  snapshot() { return [...policies].map(p => p.snapshot()); },
  baseline() { return [...policies].map(p => p.baseline()); },
  trace: trace.entries, get dropped() { return trace.dropped; },
  resetMetrics() { metrics={}; }, metrics() { return structuredClone(metrics); },
  build() { return JSON.parse(document.querySelector('meta[name="pilot-build"]')?.getAttribute('content') ?? '{}'); },
};
