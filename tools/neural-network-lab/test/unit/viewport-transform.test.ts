import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { transformViewport, normalizeWheelDelta, wheelScale, clientToViewportAnchor } from '../../src/plot/viewport-transform.ts';
import type { RendererExtent, ViewportAnchor } from '../../src/plot/viewport-transform.ts';
import { exact, rounded, add, div } from '../../src/plot/viewport-exact.ts';
import { panViewport } from '../../src/plot/viewport.ts';
import { createDocumentStore, createEmptyDocument } from '../../src/state/index.ts';
import type { Viewport } from '../../src/state/index.ts';

const base = Object.freeze({ xMin: 2, xMax: 14, yMin: -12, yMax: 4 });
const extent = Object.freeze({ width: 800, height: 600 });
const anchor = Object.freeze({ u: .25, v: .75 });
const n1 = { xMin: 3.5, xMax: 9.5, yMin: -6, yMax: 2 };
const n5 = { xMin: 2.75, xMax: 8.75, yMin: -6, yMax: 2 };
const oracle = JSON.parse(readFileSync(new URL('../fixtures/viewport-oracle.json', import.meta.url), 'utf8')) as {
  cases: { name: string; viewport: Viewport; initial: ViewportAnchor; current: ViewportAnchor; scale: number;
    extent: RendererExtent; expected: Viewport | null }[];
  irrational: { scale: string; bounds: Record<keyof Viewport, string> };
  subnormal: { delta: number; idealMinValueUnits: string; relativeError: string };
  wheel: { delta: number; ideal: string }[];
};

test('E2.9g.1 N1/N2/N5: literal bounds, fixed/moving/outside anchors, inputs immutable', () => {
  const current = Object.freeze({ u: .375, v: .75 });
  assert.deepEqual(transformViewport(base, anchor, anchor, .5, extent), n1);
  assert.deepEqual(transformViewport(base, anchor, current, .5, extent), n5);
  assert.deepEqual(transformViewport(base, anchor, anchor, 2, extent), { xMin: -1, xMax: 23, yMin: -24, yMax: 8 });
  assert.deepEqual(transformViewport(base, { u: .5, v: .5 }, { u: .5, v: .5 }, .5, extent),
    { xMin: 5, xMax: 11, yMin: -8, yMax: 0 });
  assert.deepEqual(transformViewport(base, { u: 0, v: 1 }, { u: 0, v: 1 }, .5, extent),
    { xMin: 2, xMax: 8, yMin: -4, yMax: 4 });
  assert.deepEqual(transformViewport(base, { u: -.5, v: 1.5 }, { u: 1.5, v: -.5 }, .5, extent),
    { xMin: -13, xMax: -7, yMin: 16, yMax: 24 });
  assert.deepEqual(base, { xMin: 2, xMax: 14, yMin: -12, yMax: 4 });
  assert.deepEqual(anchor, { u: .25, v: .75 }); assert.deepEqual(current, { u: .375, v: .75 });
  assert.deepEqual(extent, { width: 800, height: 600 });
});

test('E2.9g.1: independent Fraction + high-precision Decimal oracle, both successful and rejected geometry', () => {
  for (const c of oracle.cases) {
    for (const object of [c.viewport, c.initial, c.current, c.extent]) Object.freeze(object);
    const run = () => transformViewport(c.viewport, c.initial, c.current, c.scale, c.extent);
    if (c.expected === null) assert.throws(run, RangeError, c.name);
    else assert.deepEqual(run(), c.expected, c.name);
  }
  assert.ok(oracle.cases.filter(c => c.expected !== null).length >= 30);
  assert.ok(oracle.cases.filter(c => c.expected === null).length >= 7);
});

test('E2.9g.1 N3: pixel/line/page, accumulated delta independent of event/frame count, irrational oracle', () => {
  for (const [mode, delta] of [[0, -600], [1, -37.5], [2, -1]]) {
    const d = normalizeWheelDelta(mode, delta, 600);
    assert.equal(d, -600); assert.equal(wheelScale(d), .5);
    assert.deepEqual(transformViewport(base, anchor, anchor, wheelScale(d), extent), n1);
  }
  for (const count of [6, 60, 600]) {
    let total = 0;
    for (let i = 0; i < count; i++) total += normalizeWheelDelta(0, -600 / count, 600);
    assert.equal(total, -600);
    assert.deepEqual(transformViewport(base, anchor, anchor, wheelScale(total), extent), n1);
  }
  assert.equal(normalizeWheelDelta(0, -.125, 600), -.125);
  assert.equal(normalizeWheelDelta(1, -.125, 600), -2);
  assert.equal(normalizeWheelDelta(2, -.125, 600), -75);
  const s = wheelScale(-300), ideal = Number(oracle.irrational.scale);
  assert.ok(Math.abs(s - ideal) <= Number.EPSILON * ideal);
  const candidate = transformViewport(base, anchor, anchor, s, extent);
  for (const key of Object.keys(candidate) as (keyof Omit<Viewport,'coordinates'>)[]) {
    const expected = Number(oracle.irrational.bounds[key]);
    assert.ok(Math.abs(candidate[key] - expected) <= 4 * Number.EPSILON * Math.abs(expected), key);
  }
  assert.equal(wheelScale(-600 + 600), 1);
  assert.strictEqual(transformViewport(base, anchor, anchor, wheelScale(0), extent), base);
  for (const c of oracle.wheel) {
    const reference = Number(c.ideal), actual = wheelScale(c.delta);
    assert.ok(Math.abs(actual - reference) / reference < 4 * Number.EPSILON, `high-precision wheel D=${c.delta}`);
  }
});

test('E2.9g.1: exact identity, no drifting fractional endpoints, subnormal ties and overflow rounding', () => {
  const fractional = Object.freeze({ xMin: .1, xMax: .3, yMin: -.7, yMax: .2 });
  for (let i = 0; i < 100; i++) assert.strictEqual(transformViewport(fractional, anchor, anchor, 1, extent), fractional);
  assert.equal(rounded(div(exact(1), exact(10))), .1);
  assert.equal(rounded(div(exact(Number.MIN_VALUE), exact(2))), 0);
  assert.equal(rounded(div(exact(3 * Number.MIN_VALUE), exact(2))), 2 * Number.MIN_VALUE);
  assert.equal(rounded(div(exact(5 * Number.MIN_VALUE), exact(2))), 2 * Number.MIN_VALUE);
  assert.equal(rounded(add(exact(Number.MAX_VALUE), exact(2 ** 969))), Number.MAX_VALUE);
  assert.equal(rounded(add(exact(Number.MAX_VALUE), exact(2 ** 970))), Infinity);
  assert.equal(rounded(add(exact(-Number.MAX_VALUE), exact(-(2 ** 970)))), -Infinity);
});

test('E2.9g.1: округлений pan no-op залежить від anchor envelope; mouse pan зберігає власну семантику', () => {
  const viewport = Object.freeze({ xMin: 1, xMax: 1 + Number.EPSILON, yMin: -1, yMax: 1 });
  const initial = Object.freeze({ u: .5, v: .5 });
  const large = Object.freeze({ u: .6, v: .5 });
  const small = Object.freeze({ u: .5 + 2 ** -30, v: .5 });
  const delta = Object.freeze({ x: 80, y: 0 });
  const rendererExtent = Object.freeze({ width: 800, height: 600 });
  const before = structuredClone({ viewport, initial, large, small, delta, rendererExtent });
  // Незалежний literal: обидва округлені endpoints незмінні, span=2^-52.
  // Світовий anchor=1+2^-53, отже його нормована позиція залишається .5.
  // Scale error=0, X tolerance=2^-26: похибка ~.1 завелика, 2^-30 допустима.
  const expected = { xMin: 1, xMax: 1.0000000000000002, yMin: -1, yMax: 1 };
  assert.deepEqual(panViewport(viewport, delta, rendererExtent), expected);
  assert.throws(() => transformViewport(viewport, initial, large, 1, rendererExtent), RangeError);
  assert.deepEqual(transformViewport(viewport, initial, small, 1, rendererExtent), expected);
  assert.strictEqual(transformViewport(viewport, initial, initial, 1, rendererExtent), viewport);
  assert.deepEqual({ viewport, initial, large, small, delta, rendererExtent }, before);
});

test('E2.9g.1: client → renderer normalized geometry, fractional rect, outside host, stable intermediates', () => {
  const rect = Object.freeze({ left: 10.25, top: 20.5, width: 800.5, height: 600.25 });
  const client = Object.freeze({ x: 210.375, y: 170.5625 });
  assert.deepEqual(clientToViewportAnchor(client, rect, extent), anchor);
  assert.deepEqual(clientToViewportAnchor({ x: -390, y: 920.875 }, rect, extent), { u: -.5, v: -.5 });
  assert.deepEqual(clientToViewportAnchor({ x: rect.left, y: rect.top }, rect, extent), { u: 0, v: 1 });
  const a = clientToViewportAnchor(client, rect, extent);
  assert.deepEqual(transformViewport(base, a, a, .5, extent), n1);
  // A finite normalized result despite overflowing client-left in naive order.
  const extreme = clientToViewportAnchor({ x: Number.MAX_VALUE, y: 0 },
    { left: -Number.MAX_VALUE, top: 0, width: 800, height: 600 }, extent);
  assert.equal(extreme.u, Number.MAX_VALUE / 400); assert.equal(extreme.v, 1);
  assert.deepEqual(rect, { left: 10.25, top: 20.5, width: 800.5, height: 600.25 });
  assert.deepEqual(client, { x: 210.375, y: 170.5625 });
});

test('E2.9g.1 N8: invalid viewport/extent/anchors/scales, identity also validates, no partial axis', () => {
  for (const s of [0, -1, Infinity, -Infinity, NaN, Number.MIN_VALUE])
    assert.throws(() => transformViewport(base, anchor, anchor, s, extent), RangeError);
  for (const e of [{ width: 0, height: 600 }, { width: 800.5, height: 600 }, { width: 16385, height: 600 },
    { width: 800, height: NaN }, { width: 800, height: -1 }])
    assert.throws(() => transformViewport(base, anchor, anchor, 1, e), RangeError);
  for (const v of [{ ...base, xMin: NaN }, { ...base, xMin: 14 }, { ...base, yMax: Infinity },
    { ...base, xMin: -Number.MAX_VALUE, xMax: Number.MAX_VALUE }, { ...base, xMin: 0, xMax: Number.MIN_VALUE }])
    assert.throws(() => transformViewport(v, anchor, anchor, 1, extent), RangeError);
  for (const a of [{ u: NaN, v: 0 }, { u: 0, v: Infinity }]) {
    assert.throws(() => transformViewport(base, a, anchor, .5, extent), RangeError);
    assert.throws(() => transformViewport(base, anchor, a, .5, extent), RangeError);
  }
  const lost = Object.freeze({ ...base, yMin: 1, yMax: 1 + Number.EPSILON });
  assert.throws(() => transformViewport(lost, { u: 0, v: 0 }, { u: 0, v: 0 }, 1 + Number.EPSILON, extent), RangeError);
  assert.deepEqual(lost, { ...base, yMin: 1, yMax: 1 + Number.EPSILON });
});

test('E2.9g.1: invalid modes/delta/rect/client; nonzero zoom lost to rounding is a refusal', () => {
  for (const mode of [-1, 3, .5, NaN, Infinity]) assert.throws(() => normalizeWheelDelta(mode, 1, 600), RangeError);
  for (const d of [NaN, Infinity, -Infinity]) {
    assert.throws(() => normalizeWheelDelta(0, d, 600), RangeError);
    assert.throws(() => wheelScale(d), RangeError);
  }
  for (const d of [1e308, -1e308, Number.MIN_VALUE, -Number.MIN_VALUE, 1e-20]) assert.throws(() => wheelScale(d), RangeError);
  // 2^(-644000/600) = 2^(2/3)*MIN_VALUE, which rounds to 2*MIN_VALUE:
  // ~25.99% factor error, even though the factor remains positive.
  const rawFactor = 2 ** (oracle.subnormal.delta / 600);
  assert.equal(rawFactor, 2 * Number.MIN_VALUE);
  const idealUnits = Number(oracle.subnormal.idealMinValueUnits);
  // Subtract in the units domain before dividing, avoiding a second rounded
  // subtraction of 1. Keep the same strict error bound against Decimal.
  assert.ok(Math.abs(((rawFactor / Number.MIN_VALUE) - idealUnits) / idealUnits
    - Number(oracle.subnormal.relativeError)) < Number.EPSILON);
  assert.ok(Number(oracle.subnormal.relativeError) > .25);
  assert.throws(() => wheelScale(oracle.subnormal.delta), RangeError);
  assert.equal(wheelScale(-644400), Number.MIN_VALUE);
  for (const height of [0, 1.5, 16385, NaN]) assert.throws(() => normalizeWheelDelta(0, 1, height), RangeError);
  assert.throws(() => normalizeWheelDelta(1, Number.MAX_VALUE, 600), RangeError);
  assert.throws(() => normalizeWheelDelta(2, Number.MAX_VALUE, 600), RangeError);
  const rect = { left: 0, top: 0, width: 800, height: 600 };
  for (const bad of [{ ...rect, left: NaN }, { ...rect, top: Infinity }, { ...rect, width: 0 },
    { ...rect, height: -1 }, { ...rect, width: 801 }])
    assert.throws(() => clientToViewportAnchor({ x: 0, y: 0 }, bad, extent), RangeError);
  assert.throws(() => clientToViewportAnchor({ x: Infinity, y: 0 }, rect, extent), RangeError);
});

test('E2.9g.1: test-only dispatch wrapper proves atomic rejection and redo preservation, not production guards', () => {
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), viewport: base }, { source: '(8,-4)' }));
  store.dispatch({ type: 'set-viewport', viewport: n1 }); store.undo();
  const before = store.getSnapshot(); let notifications = 0, dispatches = 0;
  store.subscribe(() => notifications++);
  // Deliberately test-only: ownership/history/lock integration belongs to g.2.
  function apply(s: number, locked = false, cancelled = false) {
    if (locked || cancelled) return;
    const candidate = transformViewport(store.getSnapshot().document.viewport, anchor, anchor, s, extent);
    dispatches++; store.dispatch({ type: 'set-viewport', viewport: candidate });
  }
  assert.throws(() => apply(0), RangeError);
  apply(.5, true); apply(.5, false, true);
  assert.strictEqual(store.getSnapshot(), before); assert.equal(dispatches, 0); assert.equal(notifications, 0);
  apply(wheelScale(-600 + 600));
  assert.strictEqual(store.getSnapshot(), before); assert.equal(notifications, 0);
  assert.equal(store.redo(), true); assert.deepEqual(store.getSnapshot().document.viewport, n1);
  store.undo(); apply(.5);
  const after = store.getSnapshot();
  assert.deepEqual(after.document, { ...before.document, viewport: n1 });
  assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
  assert.deepEqual(after.versions, { ...before.versions, viewportRevision: before.versions.viewportRevision + 3 });
});
