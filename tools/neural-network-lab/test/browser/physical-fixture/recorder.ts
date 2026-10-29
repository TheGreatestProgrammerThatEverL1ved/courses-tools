// Test-only, passive observation. No preventDefault/stopPropagation, input
// synthesis, capture calls, production helper imports or store writes.
export function boundedRecorder<T>(limit = 1200) {
  const entries: T[] = [];
  let dropped = 0;
  return { entries, get dropped() { return dropped; },
    add(entry: T) { if (entries.length < limit) entries.push(entry); else dropped++; } };
}

export function observeInput(target: EventTarget, receive: (event: Event, prevented: () => boolean) => void) {
  const types = ['wheel', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel',
    'gotpointercapture', 'lostpointercapture', 'gesturestart', 'gesturechange', 'gestureend',
    'click', 'scroll', 'resize', 'blur', 'visibilitychange'];
  const listen = (event: Event) => receive(event, () => event.defaultPrevented);
  for (const type of types) target.addEventListener(type, listen, { capture: true, passive: true });
  return () => { for (const type of types) target.removeEventListener(type, listen, true); };
}
