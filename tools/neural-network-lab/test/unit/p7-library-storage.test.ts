import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocalLibrary } from '../../src/persistence/local-library.ts';

const metadata = {documentId: 'original', title: 'Оригінал'};
const file = new Blob(['{}'], {type: 'application/json'});
const ready = async () => {};

test('library validates before touching storage; failed validation and invalid names never open IDB', async () => {
  let calls = 0;
  const library = createLocalLibrary(() => { calls++; return undefined; });
  await assert.rejects(library.save(metadata, file, null, async value => {
    assert.equal(value, file);
    throw Error('validator rejected the bytes');
  }), /validator rejected/);
  await assert.rejects(library.save({...metadata, title: ' '}, file, null, ready), /назви/);
  await assert.rejects(library.save(metadata, new Blob(['{}']), null, ready), /\.nnlab\.json/);
  assert.equal(calls, 0);
});

test('unavailable and denied IndexedDB report an error without a fallback or mutating the file', async () => {
  const missing = createLocalLibrary(() => undefined);
  await assert.rejects(missing.listWorks(), /Експорт у файл залишається доступним/);
  await assert.rejects(missing.save(metadata, file, null, ready), /Експорт у файл залишається доступним/);
  const denied = createLocalLibrary(() => { throw new DOMException('denied', 'SecurityError'); });
  await assert.rejects(denied.listWorks(), /Експорт у файл залишається доступним/);
  assert.equal(await file.text(), '{}');
});
