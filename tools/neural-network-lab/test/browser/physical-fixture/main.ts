// Test-only comprehensive session around the real App/store/Worker/renderer.
import '../plot-fixture/main.tsx';
import { boundedRecorder, canonicalRecorder, observeInput } from './recorder.ts';
import { recordingPolicy } from './policy.ts';
import { parameters } from '../../../src/network/model.ts';

const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
const status = (message: string) => { document.getElementById('record-status')!.textContent = message; };
field('system').value = navigator.userAgent;
field('duration').value = String(recordingPolicy.defaultDurationMs);
const rectOf = (el: Element | null) => {
  const r = el?.getBoundingClientRect();
  return r && { left: r.left, top: r.top, width: r.width, height: r.height };
};
function state() {
  const s = window.__plot.store.getSnapshot();
  const diagram=document.querySelector<HTMLElement>('.network-svg-scroll'),matrix=diagram?.querySelector<SVGGElement>('[data-network-camera]')?.getCTM();
  const selected=s.document.items.find(i=>i.id===s.session.selectedItemId),network=s.document.network,parameter=network?parameters(network).find(p=>p.id===s.session.selectedNetworkId):undefined;
  return { at: performance.now(), work:s.work,selection:s.session,workspace:s.workspace,
    selectedSource:selected?.kind==='math'?{id:selected.id,source:selected.source.slice(0,2000)}:undefined,
    network:network?{id:network.id,shape:[network.inputs.length,...network.layers.map(l=>l.neurons.length)],inputs:network.inputs.map(i=>({id:i.id,value:i.value})),sweepInputId:network.sweepInputId,selectedParameter:parameter?{id:parameter.id,value:parameter.value}:undefined,outputs:document.querySelector('[data-network-outputs]')?.textContent}:undefined,
    diagram:diagram?{rect:rectOf(diagram),scale:Number(diagram.dataset.networkScale),x:Number(diagram.dataset.networkX),y:Number(diagram.dataset.networkY),width:Number(diagram.dataset.networkWidth),height:Number(diagram.dataset.networkHeight),dragging:diagram.dataset.dragging==='true',matrix:matrix?{a:matrix.a,b:matrix.b,c:matrix.c,d:matrix.d,e:matrix.e,f:matrix.f}:undefined}:undefined,
    file:{dirty:document.querySelector('[data-file-dirty]')?.getAttribute('data-file-dirty'),resources:s.resources.map(r=>({id:r.id,sha256:r.sha256,byteLength:r.byteLength}))},
    viewport: s.document.viewport, history: s.history, versions: s.versions,
    source: s.document.expressionSource, rect: rectOf(document.querySelector('.plot-board')),
    locked: document.querySelector('.plot-lock')?.getAttribute('aria-pressed'),
    phase: (document.querySelector('.plot-panel') as HTMLElement | null)?.dataset.phase,
    scroll: [scrollX, scrollY], dpr: devicePixelRatio,
    visual: visualViewport && { scale: visualViewport.scale, x: visualViewport.offsetLeft,
      y: visualViewport.offsetTop, width: visualViewport.width, height: visualViewport.height } };
}
function demonstration(){const s=window.__plot.store.getSnapshot();return {document:s.document,selection:s.session,workspace:s.workspace,work:s.work,resources:s.resources.map(({blob:_blob,...metadata})=>metadata)};}
function canonicalContent(){const {document,...rest}=demonstration();const {viewport:_viewport,...content}=document;return JSON.stringify({...rest,document:content,selection:undefined,workspace:undefined});}
function geometry() {
  const s = window.__plot.stats();
  return { box: s.box, width: s.width, height: s.height, points: s.points,
    curves: s.curves.slice(0, 12).map(c => ({ count: c.x.length,
      samples: c.x.slice(0, 8).map((x: number, i: number) => [x, c.y[i], c.screen[i]]), visible: c.visible })),
    labels: [...document.querySelectorAll('.plot-point-label, .plot-curve-label')].map(el => ({
      text: el.textContent, rect: rectOf(el), surface: rectOf(el.closest('.plot-surface')),
      visible: getComputedStyle(el).visibility })) };
}
const metadata = () => Object.fromEntries(['performer', 'device', 'system', 'zoom', 'scenario'].map(id =>
  [id, field(id).value.trim() || (id === 'zoom' ? 'не вказано' : '')]));
const coverage = () => [...document.querySelectorAll<HTMLInputElement>('[name="coverage"]:checked')].map(el => el.value);
type InputRecord = Record<string, unknown>;
let session: ReturnType<typeof begin> | undefined;
let detach: (() => void) | undefined;
let sealed: Record<string, unknown> | undefined;
let saved = false, preparing = false, saving = false;
const contacts = new Set<number>();
function begin(durationMs: number) {
  return { schema: 'nnlab-physical-v1', protocol: 'comprehensive-v1',
    build: document.querySelector('meta[name="physical-build"]')?.getAttribute('content'),
    started: new Date().toISOString(), metadata: metadata(),
    limits: { durationMs, maxEvents: recordingPolicy.maxEvents, maxStates: recordingPolicy.maxStates,maxCanonicalEntries:recordingPolicy.maxCanonicalEntries,maxCanonicalUnits:recordingPolicy.maxCanonicalUnits },
    environment: { ua: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints,
      screen: { width: screen.width, height: screen.height }, window: [innerWidth, innerHeight] },
    initial: state(), initialDemonstration:demonstration(), initialGeometry: geometry(), setups: [] as InputRecord[],
    events: boundedRecorder<InputRecord>(recordingPolicy.maxEvents), states: boundedRecorder<ReturnType<typeof state>>(recordingPolicy.maxStates),canonical:canonicalRecorder() };
}
function syncButtons() {
  const active = window.__plot.store.getSnapshot().history.transactionActive;
  button('start').disabled = preparing || !!detach || (!!sealed && !saved) || saving;
  button('stop').disabled = !detach;
  button('save').disabled = !sealed || saving;
  button('download').disabled = !sealed || saving;
  for (const id of ['point', 'curve']) button(id).disabled = active || preparing || (!!sealed && !saved);
  (document.getElementById('session-settings') as HTMLFieldSetElement).disabled = !!detach || preparing;
}
function stop(reason: string) {
  if (!session || !detach) return;
  const incomplete = window.__plot.store.getSnapshot().history.transactionActive || contacts.size > 0;
  detach(); detach = undefined;
  sealed = { ...session, events: session.events.entries, states: session.states.entries,canonical:session.canonical.entries,canonicalUnits:session.canonical.units,
    dropped: { events: session.events.dropped, states: session.states.dropped,canonical:session.canonical.dropped },
    final: state(), finalDemonstration:demonstration(), finalGeometry: geometry(), stopped: new Date().toISOString(),
    reason: reason + (incomplete ? '; active-gesture; incomplete' : '') };
  saved = false;
  contacts.clear();
  syncButtons();
  (document.getElementById('observations') as HTMLDetailsElement).open = true;
  document.getElementById('progress')!.textContent = 'Запис завершено';
  const partial = incomplete || session.events.dropped + session.states.dropped + session.canonical.dropped > 0;
  status((partial ? 'Запис частковий. ' : 'Запис завершено. ') + 'Додайте спостереження та збережіть один файл сеансу.');
}
function preset(kind: string) {
  const store = window.__plot.store, s = store.getSnapshot();
  if (s.history.transactionActive || contacts.size) { status('Завершіть поточний жест перед зміною прикладу.'); return; }
  const before = state();
  store.replaceDocument({ ...s.document, viewport: { xMin: 2, xMax: 14, yMin: -12, yMax: 4 }, items: (s.document).items.map((item, index) => index===0 ? {...item, source: kind === 'point' ? '(8,-4)' : 'x-12', pointLabel: { text: 'Фізична точка', visible: true }, curveLabel: { text: 'Фізична крива', visible: true }} : item) });
  if (detach) session!.setups.push({ kind, at: performance.now(), before, after: state() });
  status('Приклад змінено; дочекайтеся графіка й продовжуйте той самий сеанс.');
}
async function ready() {
  await new Promise<void>((resolve, reject) => {
    const observer = new MutationObserver(check);
    const timeout = window.setTimeout(() => { observer.disconnect(); reject(new Error('Графік ще не готовий. Спробуйте почати після його появи.')); }, 10000);
    function check() {
      const s = state(), g = geometry(), v = s.viewport;
      if (!['ready','partial','domain'].includes(s.phase??'') || !s.rect || g.width !== Math.floor(s.rect.width) || g.height !== Math.floor(s.rect.height)) return;
      const box = [v.xMin, v.yMax, v.xMax, v.yMin];
      if (!g.box?.every((x: number, i: number) => Math.abs(x - box[i]) <= 1e-10 * Math.max(1, Math.abs(box[i])))) return;
      if (s.source === '(8,-4)' && g.points.length !== 1 || s.source === 'x-12' && !g.curves.length) return;
      observer.disconnect(); clearTimeout(timeout); resolve();
    }
    observer.observe(document.getElementById('root')!, { subtree: true, childList: true, attributes: true });
    check();
  });
}
button('start').onclick = async () => {
  if (preparing || detach || sealed && !saved) return;
  if (!field('performer').value.trim() || !field('device').value.trim()) { status('Вкажіть виконавця та пристрій.'); return; }
  if (window.__plot.store.getSnapshot().history.transactionActive) { status('Спершу завершіть поточний жест.'); return; }
  const durationMs = Number(field('duration').value);
  if (!recordingPolicy.durationsMs.includes(durationMs)) return;
  if (!window.__plot.store.getSnapshot().document.items.some(i=>i.kind==='math'&&(i.binding||i.source.trim()))&&!window.__plot.store.getSnapshot().document.network) {
    if(c2){status('Спершу відкрийте переданий з іншого комп’ютера файл C2.');return;}
    preset('point');
  }
  preparing = true; syncButtons();
  status('Готуємо графік до запису…');
  (document.getElementById('preparation') as HTMLDetailsElement).open = false;
  try { await ready(); } catch (error) { preparing = false; syncButtons(); status(String(error)); return; }
  preparing = false;
  if (sealed) {
    field('notes').value = '';
    for (const el of document.querySelectorAll<HTMLInputElement>('[name="coverage"]')) el.checked = false;
  }
  (document.getElementById('observations') as HTMLDetailsElement).open = false;
  session = begin(durationMs); const current = session; sealed = undefined; saved = false;
  contacts.clear();
  current.canonical.add(performance.now(),window.__plot.store.getSnapshot().versions.documentEpoch,canonicalContent());
  // Flags are finalized in the next task: a microtask can precede native host listeners.
  let task: number | undefined;
  const pending: (() => void)[] = [];
  const finalize = () => {
    if (task !== undefined) clearTimeout(task);
    task = undefined;
    for (const finish of pending.splice(0)) finish();
  };
  const unlisten = observeInput(window, (event, prevented) => {
    if (performance.now() - current.initial.at >= durationMs) { stop('time-limit'); return; }
    if (event.type === 'blur' && event.target === window || event.type === 'visibilitychange' && document.hidden) contacts.clear();
    if (event instanceof PointerEvent) {
      if (event.type === 'pointerdown') contacts.add(event.pointerId);
      if (event.type === 'pointerup' || event.type === 'pointercancel') contacts.delete(event.pointerId);
      if (event.type === 'pointermove' && event.pointerType !== 'touch' && !event.buttons) return;
    }
    const path = event.composedPath().filter((el): el is Element => el instanceof Element);
    if (event.type === 'mouseenter' || event.type === 'mouseleave') {
      if (!(event.target instanceof Element) || !event.target.classList.contains('plot-board')) return;
    }
    if (event instanceof KeyboardEvent && !event.ctrlKey && !event.altKey && !event.metaKey
      && !['Enter', 'Escape', 'Tab', ' ', 'Control', 'Shift', 'Alt', 'Meta', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '-', '=', 'Home'].includes(event.key)) return;
    const control = path.find(el => el.matches('button, input, select, textarea, math-field, a, [contenteditable]'));
    const record: InputRecord = { type: event.type, at: performance.now(), timestamp: event.timeStamp,
      trusted: event.isTrusted, cancelable: event.cancelable, target: path[0]?.tagName,
      path: path.slice(0, 7).map(el => (el.tagName + '.' + el.classList.value).slice(0, 160)),
      control: control && { tag: control.tagName, id: control.id,
        label: (control.getAttribute('aria-label') || control.getAttribute('title') || (control.tagName === 'BUTTON' ? control.textContent : '') || '').slice(0, 120) },
      overBoard: path.some(el => el.classList.contains('plot-board')), overDiagram:path.some(el=>el.classList.contains('network-svg-scroll')), before: state() };
    if(control instanceof HTMLInputElement||control instanceof HTMLSelectElement||control instanceof HTMLTextAreaElement)record.value={text:control.value.slice(0,2000),...('checked' in control?{checked:control.checked}:{}),...(control instanceof HTMLInputElement&&control.files?{files:[...control.files].map(f=>({name:f.name,size:f.size,type:f.type}))}:{})};
    if (event instanceof WheelEvent) {
      const mode = event.deltaMode;
      Object.assign(record, { mode, dx: event.deltaX, dy: event.deltaY, dz: event.deltaZ });
    }
    if (event instanceof MouseEvent || event instanceof KeyboardEvent) Object.assign(record,
      { ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey, shift: event.shiftKey });
    if (event instanceof MouseEvent) Object.assign(record, { x: event.clientX, y: event.clientY, buttons: event.buttons });
    if (event instanceof KeyboardEvent) Object.assign(record, { key: event.key, code: event.code, repeat: event.repeat });
    if (event instanceof PointerEvent) Object.assign(record, { id: event.pointerId, pointerType: event.pointerType,
      captured: document.querySelector('.plot-board')?.hasPointerCapture(event.pointerId),diagramCaptured:document.querySelector('.network-svg-scroll')?.hasPointerCapture(event.pointerId) });
    if (event.type.startsWith('gesture')) {
      const gesture = event as Event & { scale?: number; rotation?: number };
      Object.assign(record, { scale: gesture.scale, rotation: gesture.rotation });
    }
    if (event.type === 'scroll' && event.target instanceof Element) record.targetScroll = [event.target.scrollLeft, event.target.scrollTop];
    if (current.events.entries.length + pending.length >= recordingPolicy.maxEvents) {
      finalize(); current.events.add(record); stop('capacity-limit; incomplete'); return;
    }
    pending.push(() => { record.defaultPrevented = prevented(); record.afterDispatch = state(); current.events.add(record); });
    task ??= window.setTimeout(finalize, 0);
  }, document.querySelector('.plot-board'));
  const addState = () => { const s=window.__plot.store.getSnapshot();if(!current.canonical.add(performance.now(),s.versions.documentEpoch,canonicalContent())){stop('canonical-capacity-limit; incomplete');return;}if (!current.states.add(state())) stop('capacity-limit; incomplete'); };
  const unsubscribe = window.__plot.store.subscribe(addState);
  const diagramObserver=new MutationObserver(records=>{
    if(session===current&&records.some(record=>record.target instanceof Element&&record.target.hasAttribute('data-network-camera')))addState();
  });
  const diagramPanel=document.querySelector('#network-panel');
  if(diagramPanel)diagramObserver.observe(diagramPanel,{subtree:true,attributes:true,attributeFilter:['transform']});
  visualViewport?.addEventListener('resize', addState, { passive: true });
  visualViewport?.addEventListener('scroll', addState, { passive: true });
  const deadline = window.setTimeout(() => stop('time-limit'), durationMs);
  const progress = window.setInterval(() => {
    const left = Math.max(0, Math.ceil((durationMs - (performance.now() - current.initial.at)) / 1000));
    document.getElementById('progress')!.textContent = 'Запис ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  }, 1000);
  detach = () => {
    unlisten(); unsubscribe(); diagramObserver.disconnect(); finalize(); clearTimeout(deadline); clearInterval(progress);
    visualViewport?.removeEventListener('resize', addState); visualViewport?.removeEventListener('scroll', addState);
  };
  syncButtons();
  document.getElementById('progress')!.textContent = 'Запис: ' + durationMs / 60000 + ' хв';
  status('Вільно випробуйте інструмент. Точку й криву можна перемикати в цьому ж записі.');
};
button('stop').onclick = () => {
  if (window.__plot.store.getSnapshot().history.transactionActive || contacts.size) { status('Відпустіть контакти й дочекайтеся завершення жесту.'); return; }
  stop('operator');
};
function report() { return { ...sealed, notes: field('notes').value, coverage: coverage() }; }
button('save').onclick = async () => {
  if (!sealed || saving) return;
  saving = true; syncButtons();
  try {
    const body = JSON.stringify({ ...report(), token: document.querySelector('meta[name="physical-token"]')?.getAttribute('content') });
    if (new Blob([body]).size > recordingPolicy.maxReportBytes) throw new Error('Файл завеликий для локального сервера. Скористайтеся «Завантажити JSON».');
    const response = await fetch('/__physical', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    saved = true;
    status('Збережено локально: ' + await response.text() + '. Повідомте Codex назву сеансу.');
  } catch (error) { status('Не збережено: ' + String(error) + ' Запис залишається в цій вкладці; можна повторити або завантажити JSON.'); }
  finally { saving = false; syncButtons(); }
};
button('download').onclick = () => {
  if (!sealed) return;
  const blob = new Blob([JSON.stringify(report(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = 'nnlab-comprehensive-' + Date.now() + '.json'; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  saved = true; syncButtons(); status('Завантаження JSON розпочато. Запис також доступний для збереження на локальному сервері.');
};
for (const kind of ['point', 'curve']) button(kind).onclick = () => preset(kind);
window.__plot.store.subscribe(syncButtons);
window.addEventListener('pagehide', () => detach?.(), { once: true });
syncButtons();

// On the second computer the reviewer imports the file they transported,
// explicitly, through the same UI. Do not silently seed this origin's store.
const c2=document.querySelector('meta[name="physical-c2"]')?.getAttribute('content');
if(c2){
 field('scenario').value='C2 — інтерактивна демонстрація';
 for(const id of ['point','curve'])button(id).hidden=true;
 const guide=document.getElementById('scenario-guidance')!;
 guide.textContent='Орієнтири C2: імпорт файла з іншого комп’ютера, анімація/дії/ticker і пауза, тон і вимкнення, залежна крива й збережена вибірка, локальні ревізії та PNG/SVG у двох темах. Порядок довільний. ';
 const fixture=document.createElement('a');fixture.href=c2;fixture.textContent='Завантажити початковий файл C2 (для першого комп’ютера)';
 guide.append(fixture);
 const subjects:Record<string,string>={'c2-portability':'Другий ПК: файл, зображення, paused playback і вибірка','c2-playback':'Анімація, дії, ticker і спільна пауза','c2-audio':'Фізичне слухання й вимкнення тону','c2-analysis':'Графіки, статистика та залежна геометрія','c2-library':'Бібліотека, копія, ревізії й скасування','c2-export':'Обидві теми та відкриття PNG/SVG'};
 document.getElementById('coverage')!.replaceChildren(...Object.entries(subjects).map(([value,text])=>{
  const label=document.createElement('label'),input=document.createElement('input');
  input.type='checkbox';input.name='coverage';input.value=value;label.append(input,` ${text}`);return label;
 }));
}

// Optional C1 preparation uses the same file input/Worker/atomic import as users.
const scene=document.querySelector('meta[name="physical-scene"]')?.getAttribute('content');
if(scene){
 preparing=true;syncButtons();status('Готуємо комплексну демонстрацію C1…');
 void (async()=>{
  const response=await fetch(scene);if(!response.ok)throw Error('Не вдалося отримати демонстрацію C1.');
  const file=new File([await response.blob()],'C1.nnlab.json',{type:'application/json'});
  await new Promise<void>((resolve,reject)=>{
   let observer:MutationObserver|undefined;
   const timer=window.setTimeout(()=>{observer?.disconnect();off();reject(Error('Не вдалося підготувати C1; перегляньте повідомлення імпорту.'));},10000);
   const finish=()=>{clearTimeout(timer);observer?.disconnect();off();resolve();};
   const off=window.__plot.store.subscribe(()=>{if(window.__plot.store.getSnapshot().work.documentId==='c1-calculator-network-v1')finish();});
    const open=()=>{const input=document.querySelector<HTMLInputElement>('input[aria-label="Файл .nnlab.json"]');if(!input)return;observer?.disconnect();const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));};
   observer=new MutationObserver(open);observer.observe(document.getElementById('root')!,{subtree:true,childList:true});open();
  });
  status('Демонстрацію C1 підготовлено. Вкажіть пристрій і почніть один запис.');
 })().catch(error=>status(String(error.message))).finally(()=>{preparing=false;syncButtons();});
}
