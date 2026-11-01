/** Read-only observation at the production guard, only in fixture builds. */
export function wheelDiagnosticsPlugin() {
  return { name: 'test-only-wheel-guards', enforce: 'pre', transform(source, id) {
    id = id.split('?')[0];
    if (id.endsWith('/src/plot/viewport-gesture.ts')) {
      const anchor = '    // Touch can own a contact/capture without publishing transaction status.';
      if (source.split(anchor).length !== 2) throw new Error('Wheel coordinator diagnostic anchor changed');
      return { code: source.replace(anchor, `    __diagnosticState: () => ({ disposed, generation, retiring: retiring.size,
      active: active ? { generation: active.token.generation, live: active.live, opened: active.opened,
        cancelled: active.cancelled, startRevision: active.startRevision } : null,
      notifying: store.isNotifying(), locked: lock.getSnapshot(), history: store.getSnapshot().history }),
${anchor}`), map: null };
    }
    if (!id.endsWith('/src/plot/wheel-zoom.ts')) return;
    const anchor = '    if (disposed || lock.getSnapshot() || outside || excluded || event.metaKey || event.altKey || event.shiftKey';
    if (source.split(anchor).length !== 2) throw new Error('Wheel guard diagnostic anchor changed');
    const observation = `    const trace = (globalThis as unknown as { __wheelGuards?: { events: unknown[]; dropped: number } });
    const records = trace.__wheelGuards ??= { events: [], dropped: 0 };
    if (records.events.length >= 64) records.dropped++;
    else records.events.push({ at: performance.now(), hover: host.matches(':hover'), outside, excluded,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      x: event.clientX, y: event.clientY, target: (event.target as Element)?.tagName,
      targetClass: (event.target as Element)?.getAttribute?.('class'),
      hit: (() => { const el = doc.elementFromPoint(event.clientX, event.clientY);
        return el && { tag: el.tagName, class: el.getAttribute('class'), inside: host.contains(el) }; })(),
      mode, dx, dy, dz, coordinator: gestures.__diagnosticState(),
      locked: lock.getSnapshot(), canBegin: gestures.canBegin(), owned: burst ? owned(burst) : null,
      burst: burst ? { total: burst.total, last: burst.last } : null, tail: tail ? { ...tail } : null,
      disposed, cancelled: event.defaultPrevented, cancelable: event.cancelable, trusted: event.isTrusted,
      modifiers: { meta: event.metaKey, alt: event.altKey, shift: event.shiftKey, ctrl: event.ctrlKey },
      history: store.getSnapshot().history });
`;
    const early = '    if (!event.cancelable) { cancel(); return; }';
    if (source.split(early).length !== 2) throw new Error('Wheel cancelable diagnostic anchor changed');
    return { code: source.replace(early, `    if (!event.cancelable) {
${observation}      cancel(); return; }`)
      .replace(anchor, observation + anchor), map: null };
  } };
}
