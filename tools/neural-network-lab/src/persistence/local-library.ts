import { createUuid } from '../ids.ts';
import { FILE_LIMITS } from './schema.ts';
import { copyWork } from './work.ts';
import type { WorkMetadata } from './work.ts';

export const LOCAL_LIBRARY_DB = 'nnlab-local-library';
export const LIBRARY_PAGE_SIZE = 24;
export const COLLECTION_TITLE_LIMIT = 100;

export interface LibraryWork extends WorkMetadata {
  readonly collection: string;
  readonly head: string;
  readonly revisionCount: number;
}
export interface LibraryRevision {
  readonly documentId: string;
  readonly revisionId: string;
  readonly number: number;
  readonly createdAt: number;
  readonly restoredFrom?: string;
}
export type WorkCursor = readonly [collection: string, title: string, documentId: string];
interface Page<T, C> { readonly entries: readonly T[]; readonly next: C | null }
type ValidateFile = (file: Blob, expectedDocumentId:string) => Promise<void>;
type Store = 'works' | 'revisions' | 'files';

export class LibraryConflict extends Error {
  constructor() {
    super('Збережена версія змінилася. Оновіть бібліотеку й перевірте останню ревізію.');
    this.name = 'LibraryConflict';
  }
}

function storageError(error: unknown): Error {
  if (error instanceof LibraryConflict) return error;
  if (error instanceof DOMException) {
    if (error.name === 'QuotaExceededError') return Error('У браузері бракує місця. Експортуйте поточну роботу у файл.');
    if (['SecurityError', 'NotAllowedError', 'InvalidStateError', 'UnknownError'].includes(error.name))
      return Error('Браузер не надав доступ до локального сховища. Експорт у файл залишається доступним.');
    return Error('Операцію з локальним сховищем не завершено. Попередні ревізії не змінено.');
  }
  return error instanceof Error ? error : Error('Локальне сховище недоступне.');
}

function collectionName(input: string): string {
  const name = input.trim();
  if (name.length > COLLECTION_TITLE_LIMIT) throw Error(`Назва колекції має містити до ${COLLECTION_TITLE_LIMIT} символів.`);
  return name;
}

/** One short connection per operation. No Blob decoding or other asynchronous
 * work inside an IDB transaction; request callbacks schedule dependent writes. */
export function createLocalLibrary(factory: () => IDBFactory | undefined = () => globalThis.indexedDB) {
  async function connect(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const idb = factory();
      if (!idb) throw Error('Браузер не надав доступ до локального сховища. Експорт у файл залишається доступним.');
      const request = idb.open(LOCAL_LIBRARY_DB, 1);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(Error('Локальну бібліотеку заблоковано іншою вкладкою. Закрийте її та повторіть.'));
      };
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => {
        if (blocked) {
          request.transaction!.abort();
          return;
        }
        const db = request.result;
        db.createObjectStore('works', {keyPath: 'documentId'}).createIndex('byCollection', ['collection', 'title', 'documentId']);
        db.createObjectStore('revisions', {keyPath: ['documentId', 'revisionId']}).createIndex('byWork', ['documentId', 'number'], {unique: true});
        db.createObjectStore('files');
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        if (blocked) db.close();
        else resolve(db);
      };
    });
  }

  async function run<T>(stores: Store[], mode: IDBTransactionMode, start: (
    tx: IDBTransaction, result: (value: T) => void, step: <R>(request: IDBRequest<R>, next: (value: R) => void) => void,
  ) => void): Promise<T> {
    let db: IDBDatabase | undefined;
    try {
      db = await connect();
      return await new Promise<T>((resolve, reject) => {
        const tx = db!.transaction(stores, mode);
        let result: T, failure: unknown;
        const guard = (action: () => void) => {
          try { action(); }
          catch (error) {
            failure = error;
            tx.abort();
          }
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(failure ?? tx.error);
        // Do not preventDefault: any request error must abort the whole write.
        tx.onerror = event => { failure ??= (event.target as IDBRequest).error; };
        guard(() => start(tx, value => { result = value; }, (request, next) => {
          request.onsuccess = () => guard(() => next(request.result));
        }));
      });
    } catch (error) {
      throw storageError(error);
    } finally {
      db?.close();
    }
  }

  async function validated(file: Blob, expectedDocumentId:string, validateFile: ValidateFile): Promise<void> {
    if (!(file instanceof Blob) || file.type !== 'application/json' || file.size < 1 || file.size > FILE_LIMITS.maxFileBytes)
      throw Error('Потрібен експортований файл .nnlab.json (до 32 MiB).');
    // This bridge runs production file validation in the persistence Worker.
    await validateFile(file,expectedDocumentId);
  }

  function append(metadata: WorkMetadata, expectedHead: string | null, file: Blob, collection = '', restoredFrom?: string) {
    const {documentId, title} = metadata;
    const revisionId = createUuid();
    return run<LibraryWork>(['works', 'revisions', 'files'], 'readwrite', (tx, result, step) => {
      const works = tx.objectStore('works');
      step(works.get(documentId), (old: LibraryWork | undefined) => {
        if ((old?.head ?? null) !== expectedHead) throw new LibraryConflict();
        const revision: LibraryRevision = {
          documentId, revisionId, number: (old?.revisionCount ?? 0) + 1, createdAt: Date.now(),
          ...(restoredFrom ? {restoredFrom} : {}),
        };
        const work: LibraryWork = {documentId, title: old?.title ?? title, collection: old?.collection ?? collection,
          head: revisionId, revisionCount: revision.number};
        tx.objectStore('files').add(file, [documentId, revisionId]);
        tx.objectStore('revisions').add(revision);
        works.put(work);
        result(work);
      });
    });
  }

  function readWork(documentId: string) {
    return run<LibraryWork | undefined>(['works'], 'readonly', (tx, result, step) => {
      step(tx.objectStore('works').get(documentId), result);
    });
  }

  function readFile(documentId: string, revisionId: string) {
    return run<Blob>(['files'], 'readonly', (tx, result, step) => {
      step(tx.objectStore('files').get([documentId, revisionId]), (file: unknown) => {
        if (!(file instanceof Blob)) throw Error('Файл цієї ревізії відсутній у локальній бібліотеці.');
        result(file);
      });
    });
  }

  return {
    readWork,
    readFile,
    listWorks(after: WorkCursor | null = null) {
      return run<Page<LibraryWork, WorkCursor>>(['works'], 'readonly', (tx, result, step) => {
        const index = tx.objectStore('works').index('byCollection');
        const range = after ? IDBKeyRange.lowerBound([...after], true) : undefined;
        step(index.getAll(range, LIBRARY_PAGE_SIZE + 1), (rows: LibraryWork[]) => {
          const entries = rows.slice(0, LIBRARY_PAGE_SIZE);
          const last = entries.at(-1);
          result({entries, next: rows.length > LIBRARY_PAGE_SIZE && last ? [last.collection, last.title, last.documentId] : null});
        });
      });
    },
    listRevisions(documentId: string, before: number | null = null) {
      return run<Page<LibraryRevision, number>>(['revisions'], 'readonly', (tx, result, step) => {
        const index = tx.objectStore('revisions').index('byWork');
        const range = IDBKeyRange.bound([documentId, 0], [documentId, before ?? Number.MAX_SAFE_INTEGER], false, before !== null);
        const entries: LibraryRevision[] = [];
        step(index.openCursor(range, 'prev'), cursor => {
          if (!cursor || entries.length === LIBRARY_PAGE_SIZE) {
            result({entries, next: cursor ? entries.at(-1)!.number : null});
          } else {
            entries.push(cursor.value);
            cursor.continue();
          }
        });
      });
    },
    async save(metadata: WorkMetadata, file: Blob, expectedHead: string | null, validateFile: ValidateFile, collection = '') {
      const work = copyWork(metadata);
      const group = collectionName(collection);
      await validated(file,work.documentId,validateFile);
      return append(work, expectedHead, file, group);
    },
    async restore(work: LibraryWork, revisionId: string, validateFile: ValidateFile) {
      const {documentId, title, head} = work;
      const file = await readFile(documentId, revisionId);
      await validated(file,documentId,validateFile);
      return append({documentId, title}, head, file, '', revisionId);
    },
    organize(documentId: string, patch: Readonly<{title?: string; collection?: string}>,expected?:Pick<LibraryWork,'title'|'collection'>) {
      const title = patch.title === undefined ? undefined : copyWork({documentId, title: patch.title.trim()}).title;
      const collection = patch.collection === undefined ? undefined : collectionName(patch.collection);
      return run<LibraryWork>(['works'], 'readwrite', (tx, result, step) => {
        const works = tx.objectStore('works');
        step(works.get(documentId), (old: LibraryWork | undefined) => {
          if (!old) throw Error('Цієї роботи вже немає в локальній бібліотеці.');
          if(expected&&(title!==undefined&&old.title!==expected.title&&old.title!==title||
             collection!==undefined&&old.collection!==expected.collection&&old.collection!==collection))throw new LibraryConflict();
          const work = {...old, title: title ?? old.title, collection: collection ?? old.collection};
          works.put(work);
          result(work);
        });
      });
    },
  };
}
