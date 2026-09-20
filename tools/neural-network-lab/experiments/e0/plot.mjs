import JXG from 'jsxgraph';
import 'e0-jsxgraph.css';

export function plotProbe(geometry) {
  const timings = [], longTasks = [], samplerCalls = [], instrumented = [];
  const observer = new PerformanceObserver(list => {
    longTasks.push(...list.getEntries().map(e => ({ start: e.startTime, duration: e.duration })));
  });
  observer.observe({ type: 'longtask', buffered: true });
  // Інструментуємо всі бібліотечні семплери: готові data plots їх не потребують.
  for (const name of Object.keys(JXG.Math.Plot)) {
    if (/plotCurve|updateParametricCurve/.test(name) && typeof JXG.Math.Plot[name] === 'function') {
      const original = JXG.Math.Plot[name];
      const wrapped = function (...args) { samplerCalls.push(name); return original.apply(this, args); };
      instrumented.push({ name, original, wrapped });
      JXG.Math.Plot[name] = wrapped;
    }
  }
  const board = JXG.JSXGraph.initBoard('board', {
    title: 'Експериментальна координатна площина',
    boundingbox: [-4, 11, 6, -4], axis: true, grid: true, showCopyright: false,
    showNavigation: false, pan: { enabled: true, needShift: false },
    zoom: { enabled: true, wheel: true, needShift: false }, keyboard: { enabled: true },
    defaultAxes: { x: { ticks: { label: { display: 'internal' } } }, y: { ticks: { label: { display: 'internal' } } } }
  });
  const curves = [], extras = [];
  const colors = ['#b42318', '#175cd3', '#067647', '#9333b8'];
  const start = performance.now();
  board.suspendUpdate();
  for (let i = 0; i < geometry.curves.length; i++) {
    const data = geometry.curves[i];
    for (const s of data.segments) {
      const curve = board.create('curve', [Array.from(s.x), Array.from(s.y)], {
        strokeColor: colors[i % colors.length], strokeWidth: 2, dash: i % 3,
        doAdvancedPlot: false, RDPsmoothing: false, fixed: true, name: data.name
      });
      curves.push({ curve, name: data.name, x: s.x, y: s.y });
    }
  }
  const polygon = board.create('polygon', geometry.polygon, { fillColor: '#fdb022', fillOpacity: .12, vertices: { visible: false }, borders: { strokeWidth: 1 } });
  const point = board.create('point', [2, 2], { name: 'P', size: 5, strokeColor: '#111111', fillColor: '#ffffff', label: { display: 'internal' } });
  board.unsuspendUpdate();
  timings.push(performance.now() - start);
  let mode = 'cartesian';
  function clearExtras() { for (const item of extras) board.removeObject(item); extras.length = 0; }
  function setMode(next) {
    board.suspendUpdate(); clearExtras();
    for (const { curve } of curves) curve.setAttribute({ visible: next === 'cartesian' });
    polygon.setAttribute({ visible: next === 'cartesian' });
    mode = next;
    if (next === 'log') {
      board.setBoundingBox([-.5, 3, 2.5, -1]);
      // Adapter малює log10(x), підписи/drag повертає в одиниці x.
      board.defaultAxes.x.setAttribute({ visible: false });
      for (const [u, label] of [[0, '1'], [1, '10'], [2, '100']]) {
        extras.push(board.create('text', [u, -.25, label], { display: 'internal', fixed: true }));
        extras.push(board.create('curve', [[u, u], [0, 2.5]], { strokeColor: '#888888', dash: 2 }));
      }
      extras.push(board.create('curve', [[0, 1, 2], [0, 1, 2]], { strokeColor: '#175cd3', strokeWidth: 3 }));
      point.moveTo([1, 1]);
    } else {
      board.defaultAxes.x.setAttribute({ visible: true });
      board.setBoundingBox(next === 'polar' ? [-4, 4, 4, -4] : [-4, 11, 6, -4], next === 'polar');
      if (next === 'polar') {
        for (const r of [1, 2, 3]) {
          const xs = [], ys = [];
          for (let i = 0; i <= 180; i++) { const t = 2 * Math.PI * i / 180; xs.push(r * Math.cos(t)); ys.push(r * Math.sin(t)); }
          extras.push(board.create('curve', [xs, ys], { strokeColor: '#888888', strokeWidth: 1 }));
        }
        for (let i = 0; i < 8; i++) {
          const t = Math.PI * i / 4;
          extras.push(board.create('curve', [[0, 4 * Math.cos(t)], [0, 4 * Math.sin(t)]], { strokeColor: '#888888', strokeWidth: 1 }));
        }
      }
    }
    board.unsuspendUpdate();
  }
  function pointValue() { return { x: mode === 'log' ? 10 ** point.X() : point.X(), y: point.Y() }; }
  function snapshot() {
    return { timings, longTasks, samplerCalls, vertices: geometry.vertices, curves: geometry.curves.length,
      segments: curves.length, mode, point: pointValue(), box: board.getBoundingBox(),
      paths: curves.map(({ curve, name, x }) => ({ name, dataCount: curve.dataX.length, firstX: x[0], lastX: x.at(-1), d: curve.rendNode.getAttribute('d'), color: curve.rendNode.getAttribute('stroke') })) };
  }
  async function png() {
    await board.renderer.dumpToCanvas('export-canvas', 900, 420);
    const canvas = document.querySelector('#export-canvas'), ctx = canvas.getContext('2d');
    ctx.save(); ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.restore();
    return canvas.toDataURL('image/png');
  }
  let disposed = false;
  return { board, point, setMode, pointValue, snapshot, png,
    dispose() {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
      for (const { name, original, wrapped } of instrumented) {
        if (JXG.Math.Plot[name] === wrapped) JXG.Math.Plot[name] = original;
      }
      JXG.JSXGraph.freeBoard(board);
    },
    renderNetwork(data) {
      const target = curves.find(c => c.name === 'y: дві сигмоїди').curve;
      board.suspendUpdate();
      target.dataX = Array.from(data.geometry.x); target.dataY = Array.from(data.geometry.y);
      point.moveTo(data.point); board.unsuspendUpdate();
      return { pointY: point.Y(), curveAtInput: target.dataY[768], pathBytes: target.rendNode.getAttribute('d').length };
    },
    svg: () => board.renderer.dumpToDataURI(false),
    update: () => { const t = performance.now(); board.update(); timings.push(performance.now() - t); },
    screenPoint: () => ({ x: point.coords.scrCoords[1], y: point.coords.scrCoords[2] }) };
}
