import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

// Test the independent Library contract against the real persistence Worker,
// document store and file controller. The parent wires the product FileControls.
const fixture = `
import {createElement as h,useRef,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {Library} from '/src/persistence/Library.tsx';
import {copyPreparedWork} from '/src/persistence/copy-work.ts';
import {createLocalLibrary,LOCAL_LIBRARY_DB,LIBRARY_PAGE_SIZE} from '/src/persistence/local-library.ts';
import {createPersistenceClient} from '/src/persistence/client.ts';
import {createFileController} from '/src/persistence/controller.ts';
import {createDocumentStore} from '/src/state/store.ts';
import {Inspector} from '/src/ui/Inspector.tsx';
import {decodeResource} from '/src/resources/bytes.ts';
import '/src/styles.css';
const store=createDocumentStore();
store.setWorkTitle('Робота P7');
const controller=createFileController(store);
const client=createPersistenceClient();
const library=createLocalLibrary();
const validateFile=async(file)=>{await client.prepare(file)};
const capture=()=>{const s=store.getSnapshot();return {document:s.document,work:s.work,selection:s.session,workspace:s.workspace,resources:s.resources}};
const openDb=()=>new Promise((resolve,reject)=>{
  const r=indexedDB.open(LOCAL_LIBRARY_DB);
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});
const raw=async(store,mode,start)=>{
  const db=await openDb();
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction(store,mode), request=start(tx.objectStore(store));
    tx.oncomplete=()=>resolve(request.result);tx.onabort=()=>reject(tx.error);
  });}finally{db.close();}
};
window.libraryTest={store,controller,client,library,validateFile,capture,raw,limit:LIBRARY_PAGE_SIZE,decodeResource,openCalls:[]};
function App(){
  const s=useSyncExternalStore(store.subscribe,store.getSnapshot), state=useSyncExternalStore(controller.subscribe,controller.getSnapshot);
  const opener=useRef(null),fallback=useRef(null);
  return h('main',null,h('header',{className:'app-header'},h('h1',null,'P7 Browser'),h('div',{className:'header-controls'},
    h('button',{ref:fallback,onClick:()=>controller.exportCurrent()},'Експортувати файл'),
    h(Library,{...s.work,saveCurrent:async persist=>{const work=capture();await persist(await client.export(work),work.work);},
      openFile:async(file,title,element)=>{window.libraryTest.openCalls.push(title);opener.current=element;await controller.open(file);},
      validateFile,copyFile:async(file,title)=>{const work=copyPreparedWork(await client.prepare(file),title);
        const exported=await client.export(work);
        return {file: window.libraryTest.damageCopy ? new Blob(['broken'],{type:'application/json'}) : exported,documentId:work.work.documentId};},
    }))),h('p',{id:'current'},s.document.expressionSource),
    state.phase==='confirming'&&h(Inspector,{title:'Незбережена робота',returnFocus:opener.current,fallbackFocus:fallback,onClose:controller.cancel},
      h('button',{onClick:controller.replace},'Замінити'),h('button',{onClick:controller.cancel},'Скасувати відкриття')));
}
createRoot(document.getElementById('root')).render(h(App));
`;

async function browser(t) {
  const root = resolve(import.meta.dirname, '../..');
  const server = await createServer({root, configFile: false, server: {host: '127.0.0.1', port: 0, hmr: false},
    optimizeDeps: {noDiscovery: true, include: ['react', 'react-dom/client', 'react/jsx-dev-runtime', '@cortex-js/compute-engine']},
    plugins: [{
      name: 'p7-library-fixture',
      resolveId(id) { if (id === '/p7-library-fixture.js') return '\0p7-library-fixture.js'; },
      load(id) { if (id === '\0p7-library-fixture.js') return fixture; },
      configureServer({middlewares}) {
        middlewares.use('/p7-library.html', (_request, response) => {
          response.setHeader('Content-Type', 'text/html');
          response.end('<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><div id="root"></div><script type="module" src="/p7-library-fixture.js"></script></html>');
        });
      },
    }],
  });
  t.after(() => server.close());
  await server.listen(0);
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const browser = await chromium.launch({executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true});
  t.after(() => browser.close());
  return {browser, origin, async open(context) {
    const page = await context.newPage();
    await page.goto(origin + '/p7-library.html');
    await page.getByLabel('Локальна бібліотека', {exact: true}).waitFor();
    return page;
  }};
}

const button = (page, name) => page.getByRole('button', {name, exact: true});
const notice = (page, text) => page.getByRole('status').filter({hasText: text}).waitFor();
const reveal = page => page.getByLabel('Локальна бібліотека', {exact: true}).click();

test('P7 native IndexedDB: completion, concurrent CAS, bounded metadata lanes, cancellation and atomic failures', {timeout: 60_000}, async t => {
  const h = await browser(t);
  const context = await h.browser.newContext();
  const page = await h.open(context);
  const result = await page.evaluate(async () => {
    const {library, client, capture, validateFile, raw, limit} = window.libraryTest;
    const state = capture(), firstFile = await client.export(state);
    const original = state.work;
    const nativeAdd = IDBObjectStore.prototype.add;
    const nativeTransaction = IDBDatabase.prototype.transaction;
    const events = [];
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = nativeTransaction.apply(this, args);
      tx.addEventListener('complete', () => events.push('complete'));
      return tx;
    };
    IDBObjectStore.prototype.add = function (...args) {
      const request = nativeAdd.apply(this, args);
      if (this.name === 'files') request.addEventListener('success', () => events.push('request'));
      return request;
    };
    let first;
    try {
      first = await library.save(original, firstFile, null, validateFile);
      events.push('save-return');
    } finally {
      IDBObjectStore.prototype.add = nativeAdd;
      IDBDatabase.prototype.transaction = nativeTransaction;
    }
    const names = [];
    IDBDatabase.prototype.transaction = function (stores, ...args) {
      names.push([...stores]);
      return nativeTransaction.call(this, stores, ...args);
    };
    try {
      await library.listWorks();
      await library.listRevisions(first.documentId);
    } finally { IDBDatabase.prototype.transaction = nativeTransaction; }
    const bad = new Blob(['{invalid'], {type: 'application/json'});
    const validationError = await library.save(original, bad, first.head, validateFile).catch(e => e.message);
    // Queue all three writes in a real readwrite transaction, then abort on
    // the final request's success. Successful requests aren't commits.
    const nativePut = IDBObjectStore.prototype.put;
    let aborted = false;
    IDBObjectStore.prototype.put = function (...args) {
      const request = nativePut.apply(this, args);
      if (this.name === 'works') request.addEventListener('success', () => {
        aborted = true;
        this.transaction.abort();
      });
      return request;
    };
    const reject = promise => promise.then(() => false, () => true);
    let partialNew, partialAppend;
    try {
      partialNew = await reject(library.save({...original, documentId: 'failed-copy'}, firstFile, null, async () => {}));
      partialAppend = await reject(library.save(original, firstFile, first.head, validateFile));
    } finally { IDBObjectStore.prototype.put = nativePut; }
    const counts = await Promise.all(['works', 'files', 'revisions'].map(name => raw(name, 'readonly', s => s.count())));
    const afterAbort = await library.readWork(first.documentId);

    // These already Worker-validated bytes are used to fill the revision lane;
    // work metadata pagination is exercised below with distinct Worker exports.
    let latest = first;
    for (let i = 0; i < limit + 2; i++) latest = await library.save(original, firstFile, latest.head, async () => {});
    const page1 = await library.listRevisions(first.documentId);
    const page2 = await library.listRevisions(first.documentId, page1.next);
    for (let i = 0; i < limit; i++) {
      const metadata = {documentId: 'other' + i, title: 'Інша ' + i};
      const file = await client.export({...state, work: metadata});
      await library.save(metadata, file, null, async () => {}, 'Тека');
    }
    const works1 = await library.listWorks(), works2 = await library.listWorks(works1.next);
    return {events, names, validationError, aborted, partialNew, partialAppend, counts, sameHead: afterAbort.head === first.head,
      revisionPages: [page1.entries.map(r => r.number), page2.entries.map(r => r.number), page2.next],
      workPages: [works1.entries.length, works2.entries.length, works2.next],
      storedBinaryFields: [...works1.entries, ...page1.entries].some(row => Object.values(row).some(v => v instanceof Blob)),
      current: latest};
  });
  assert.deepEqual(result.events, ['request', 'complete', 'save-return']);
  assert.deepEqual(result.names, [['works'], ['revisions']]);
  assert.match(result.validationError, /JSON/);
  assert.ok(result.aborted && result.partialNew && result.partialAppend && result.sameHead);
  assert.deepEqual(result.counts, [1, 1, 1]);
  assert.deepEqual(result.revisionPages, [Array.from({length: 24}, (_, i) => 27 - i), [3, 2, 1], null]);
  assert.deepEqual(result.workPages, [24, 1, null]);
  assert.equal(result.storedBinaryFields, false);

  const otherTab = await h.open(context);
  const compete = p => p.evaluate(async current => {
    const {library, client, capture, validateFile} = window.libraryTest;
    const work = {documentId: current.documentId, title: current.title};
    const file = await client.export({...capture(), work});
    return library.save(work, file, current.head, validateFile).then(
      next => ({head: next.head}), error => ({error: error.name}),
    );
  }, result.current);
  const results = await Promise.all([compete(page), compete(otherTab)]);
  assert.equal(results.filter(r => r.head).length, 1);
  assert.equal(results.filter(r => r.error === 'LibraryConflict').length, 1);
  const head = results.find(r => r.head).head;
  const organize=(tab,patch)=>tab.evaluate(({work,patch})=>window.libraryTest.library.organize(work.documentId,patch,work)
    .then(result=>({title:result.title,collection:result.collection}),error=>({error:error.name})),{work:result.current,patch});
  await organize(page,{title:'Нова назва'});
  const moved=await organize(otherTab,{collection:'Нова колекція'});
  assert.deepEqual(moved,{title:'Нова назва',collection:'Нова колекція'});
  assert.deepEqual(await organize(otherTab,{title:'Суперечлива назва'}),{error:'LibraryConflict'});
  const stale = await page.evaluate(async before => {
    const {library, validateFile} = window.libraryTest;
    const history = await library.listRevisions(before.documentId), original = (await library.listRevisions(before.documentId, history.next)).entries.at(-1);
    let validationRan = false;
    const error = await library.restore(before, original.revisionId, async file => {
      await validateFile(file); validationRan = true;
    }).catch(e => e.name);
    return {error, validationRan, count: (await library.readWork(before.documentId)).revisionCount};
  }, result.current);
  assert.deepEqual(stale, {error: 'LibraryConflict', validationRan: true, count: 28});

  const quota = await page.evaluate(async id => {
    const {store, library, validateFile, raw} = window.libraryTest;
    const snapshot = store.getSnapshot();
    const work = await library.readWork(id);
    const file = await library.readFile(id, work.head);
    const counts = async () => Promise.all(['works', 'files', 'revisions'].map(name => raw(name, 'readonly', s => s.count())));
    const before = await counts();
    const nativePut = IDBObjectStore.prototype.put;
    // Deterministic quota failure after the Blob and history writes have
    // already been queued in the native transaction (no disk-filling test).
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'works') throw new DOMException('injected quota failure', 'QuotaExceededError');
      return nativePut.apply(this, args);
    };
    let error;
    try { error = await library.save(work, file, work.head, validateFile).then(() => null, e => e.message); }
    finally { IDBObjectStore.prototype.put = nativePut; }
    return {error, before, after: await counts(), head: (await library.readWork(id)).head, unchanged: store.getSnapshot() === snapshot};
  }, result.current.documentId);
  assert.match(quota.error, /бракує місця/);
  assert.deepEqual(quota.before, quota.after);
  assert.equal(quota.head, head);
  assert.equal(quota.unchanged, true);

  const deniedPage = await context.newPage();
  await deniedPage.addInitScript(() => Object.defineProperty(globalThis, 'indexedDB', {get() { throw new DOMException('denied', 'SecurityError'); }}));
  await deniedPage.goto(h.origin + '/p7-library.html');
  await reveal(deniedPage);
  await deniedPage.getByRole('alert').filter({hasText: /доступ до локального сховища/}).waitFor();
  const download = deniedPage.waitForEvent('download');
  await button(deniedPage, 'Експортувати файл').click();
  assert.match((await download).suggestedFilename(), /\.nnlab\.json$/);
  assert.equal(await page.evaluate(id => window.libraryTest.library.readWork(id).then(w => w.head), result.current.documentId), head);
});

test('P7 Library UI: name & collection are metadata, copy and restore preserve resources, explicit open prompts for dirty work', {timeout: 60_000}, async t => {
  const h = await browser(t);
  const context = await h.browser.newContext({viewport: {width: 780, height: 720}});
  const page = await h.open(context);
  const first = await page.evaluate(async () => {
    const {store, capture, decodeResource} = window.libraryTest;
    const png = await fetch('/test/fixtures/persistence/owned-pixels.png').then(r => r.arrayBuffer());
    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', png)).toHex();
    const asset = await decodeResource({id:'lesson-png', mediaType:'image/png', sha256:sha,
      encoding:'base64', byteLength:png.byteLength, data:new Uint8Array(png).toBase64()});
    store.replaceWork({...capture(), resources:[asset]});
    store.setItemSource('editor-expression', '2x');
    return {id:store.getSnapshot().work.documentId, sha};
  });
  await reveal(page);
  await button(page, 'Зберегти поточну роботу').click();
  await notice(page, 'Збережено нову ревізію.');
  await page.evaluate(() => window.libraryTest.store.setItemSource('editor-expression', '3x'));
  await button(page, 'Зберегти поточну роботу').click();
  await button(page, 'Додати ревізію').click();
  await notice(page, 'Збережено нову ревізію.');
  await button(page, 'Робота P7 · №2 · поточна робота').click();
  await button(page, 'Назва й колекція').click();
  await page.getByLabel('Назва в бібліотеці').fill('Демонстрація');
  await page.getByLabel('Колекція', {exact: true}).fill('Курс');
  await button(page, 'Зберегти назву й колекцію').click();
  await notice(page, 'Файли ревізій не змінено.');
  await page.getByRole('heading', {name: 'Курс', exact: true}).waitFor();
  await button(page, 'Копіювати').click();
  await page.getByLabel('Назва в бібліотеці').fill('Окрема копія');
  await page.evaluate(() => { window.libraryTest.damageCopy = true; });
  await button(page, 'Зберегти копію').click();
  await page.getByRole('alert').filter({hasText: 'JSON'}).waitFor();
  assert.equal(await page.evaluate(() => window.libraryTest.library.listWorks().then(p => p.entries.length)), 1);
  await page.evaluate(() => { window.libraryTest.damageCopy = false; });
  await button(page, 'Зберегти копію').click();
  await notice(page, 'Незалежну копію збережено.');
  await button(page, 'Історія').click();
  await button(page, 'Відновити №1').click();
  await button(page, 'Скасувати').click();
  assert.equal(await button(page, 'Підтвердити відновлення').count(), 0);
  const count = () => page.evaluate(id => window.libraryTest.library.readWork(id).then(w => w.revisionCount), first.id);
  assert.equal(await count(), 2);

  // A corrupt historical Blob must not become a new head.
  await page.evaluate(async id => {
    const {raw, library} = window.libraryTest;
    const base = (await library.listRevisions(id)).entries.at(-1);
    window.libraryTest.initialFile = await library.readFile(id, base.revisionId);
    await raw('files', 'readwrite', s => s.put(new Blob(['broken'], {type:'application/json'}), [id, base.revisionId]));
  }, first.id);
  await button(page, 'Відновити №1').click();
  await button(page, 'Підтвердити відновлення').click();
  await page.getByRole('alert').filter({hasText: 'JSON'}).waitFor();
  assert.equal(await count(), 2);
  await page.evaluate(async id => {
    const {raw, library, initialFile} = window.libraryTest;
    const base = (await library.listRevisions(id)).entries.at(-1);
    await raw('files', 'readwrite', s => s.put(initialFile, [id, base.revisionId]));
    window.libraryTest.store.setItemSource('editor-expression', '999');
  }, first.id);
  await button(page, 'Відновити №1').click();
  await button(page, 'Підтвердити відновлення').click();
  await notice(page, 'Щоб застосувати її, натисніть «Відкрити».');
  assert.equal(await page.locator('#current').textContent(), '999');
  assert.deepEqual(await page.evaluate(() => window.libraryTest.openCalls), []);

  const stored = await page.evaluate(async id => {
    const {library, initialFile} = window.libraryTest;
    const works = (await library.listWorks()).entries;
    const work = works.find(v => v.documentId === id), copy = works.find(v => v.documentId !== id);
    const revisions = (await library.listRevisions(id)).entries;
    const read = revision => library.readFile(id, revision.revisionId).then(blob => blob.text());
    return {work, copy, revisions, original: await read(revisions[2]), initial: await initialFile.text(),
      restored: await read(revisions[0]), previous: JSON.parse(await read(revisions[1])),
      copied: JSON.parse(await (await library.readFile(copy.documentId, copy.head)).text())};
  }, first.id);
  assert.equal(stored.initial, stored.original);
  assert.equal(stored.original, stored.restored);
  assert.equal(JSON.parse(stored.original).metadata.title, 'Робота P7');
  assert.deepEqual([stored.work.title, stored.work.collection, stored.work.revisionCount], ['Демонстрація', 'Курс', 3]);
  assert.equal(stored.revisions[0].restoredFrom, stored.revisions[2].revisionId);
  assert.equal(stored.copied.metadata.documentId, stored.copy.documentId);
  assert.notEqual(stored.copied.document.items[0].id, stored.previous.document.items[0].id);
  assert.equal(stored.copied.document.items[0].source, '3x');
  assert.notEqual(stored.copied.resources[0].id, 'lesson-png');
  assert.equal(stored.copied.resources[0].sha256, first.sha);
  assert.equal(stored.copied.resources[0].data, stored.previous.resources[0].data);
  await button(page, 'Відкрити').click();
  await page.getByRole('dialog', {name: 'Незбережена робота'}).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 1);
  assert.equal(await page.locator('.local-library').evaluate(e => e.open), false);
  assert.equal(await page.locator('#current').textContent(), '999');
  await button(page, 'Скасувати відкриття').click();
  await page.waitForFunction(() => document.activeElement === document.querySelector('.local-library > summary'));
  await reveal(page);
  await button(page, 'Відкрити').click();
  await button(page, 'Замінити').click();
  assert.equal(await page.locator('#current').textContent(), '2x');
  assert.deepEqual(await page.evaluate(() => window.libraryTest.openCalls), ['Демонстрація', 'Демонстрація']);

  const reopened = await h.open(context);
  await reveal(reopened);
  await button(reopened, 'Окрема копія · №1').click();
  await button(reopened, 'Відкрити').click();
  await reopened.waitForFunction(() => document.querySelector('#current').textContent === '3x');
  assert.equal(await reopened.locator('#current').textContent(), '3x');
});
