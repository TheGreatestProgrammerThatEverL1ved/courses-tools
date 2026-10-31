// Test-only, passive observation. No preventDefault/stopPropagation, input
// synthesis, capture calls, production helper imports or store writes.
import { recordingPolicy } from './policy.ts';

export function boundedRecorder<T>(limit = recordingPolicy.maxEvents) {
  const entries: T[] = [];
  let dropped = 0;
  return { entries, get dropped() { return dropped; },
    add(entry: T) { if (entries.length < limit) { entries.push(entry); return true; } dropped++; return false; } };
}

export function observeInput(target: EventTarget, receive: (event: Event, prevented: () => boolean) => void,
  boundaryTarget?: EventTarget | null) {
  const types = ['wheel', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel',
    'gotpointercapture', 'lostpointercapture', 'gesturestart', 'gesturechange', 'gestureend',
    'click', 'scroll', 'resize', 'blur', 'visibilitychange', 'keydown', 'keyup'];
  const boundaries = ['mouseenter', 'mouseleave'];
  const listen = (event: Event) => receive(event, () => event.defaultPrevented);
  for (const type of types) target.addEventListener(type, listen, { capture: true, passive: true });
  for (const type of boundaries) boundaryTarget?.addEventListener(type, listen, { capture: true, passive: true });
  return () => {
    for (const type of types) target.removeEventListener(type, listen, true);
    for (const type of boundaries) boundaryTarget?.removeEventListener(type, listen, true);
  };
}
