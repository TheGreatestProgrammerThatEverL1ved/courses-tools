import { boundedRecorder } from '../../../test/browser/physical-fixture/recorder.ts';
export type PilotMode = 'B' | 'G1-R';
let mode: PilotMode = 'B';
const policies = new Set<any>(), listeners = new Set<(row: any) => void>(), changes = new Set<() => void>();
const trace = boundedRecorder<any>(2000);
export function emit(event: string, detail: Record<string, unknown> = {}) {
  const row = { event, at: performance.now(), mode, ...detail };
  trace.add(row);for (const listener of listeners) listener(row);
}
export const currentMode = () => mode;
export function notify() { for (const listener of changes) listener(); }
export function register(policy) { policies.add(policy);notify();return () => { policies.delete(policy);notify(); }; }
export const canSwitch = () => [...policies].every(p => p.canSwitch());
export function setMode(next: PilotMode) {
  if (!['B','G1-R'].includes(next) || !canSwitch()) return false;
  if (next === mode) return true;
  const previous = mode;mode = next;
  const states=[...policies].map(p=>p.switchMode());
  emit('mode-change', { previous, next, states });notify();return true;
}
export const pilot = {
  get mode() { return mode; }, canSwitch, setMode,
  subscribe(listener) { listeners.add(listener);return () => listeners.delete(listener); },
  onChange(listener) { changes.add(listener);return () => changes.delete(listener); },
  snapshot() { return [...policies].map(p => p.snapshot()); },
  trace: trace.entries, get dropped() { return trace.dropped; },
  build() { return JSON.parse(document.querySelector('meta[name="pilot-build"]')?.getAttribute('content') ?? '{}'); },
};
