import { useId, useRef, useState } from 'react';
import { COLLECTION_TITLE_LIMIT, createLocalLibrary } from './local-library.ts';
import type { LibraryRevision, LibraryWork, WorkCursor } from './local-library.ts';
import { Icon } from '../ui/Icon.tsx';
import './library.css';

type LibraryProps = {
  documentId: string;
  title: string;
  saveCurrent: (persist: (file: Blob, metadata: {documentId: string; title: string}) => Promise<void>) => Promise<void>;
  openFile: (file: Blob, title: string, opener: HTMLElement, expectedDocumentId:string) => Promise<void>;
  validateFile: (file: Blob, expectedDocumentId:string) => Promise<void>;
  copyFile: (file: Blob, title: string, expectedDocumentId:string) => Promise<{file: Blob; documentId: string}>;
};
type Details = 'organize' | 'copy' | 'history' | null;
const library = createLocalLibrary();
const date = new Intl.DateTimeFormat('uk-UA', {dateStyle: 'short', timeStyle: 'short'});

/** Standalone non-modal disclosure, adjacent to the file menu. Opening closes
 * it before handing off to the file controller's validation/dirty dialog. */
export function Library({documentId, title, saveCurrent, openFile, validateFile, copyFile}: LibraryProps) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const currentId = useRef(documentId);
  currentId.current = documentId;
  const active = useRef(false);
  const revealOpenError = useRef(false);
  const collectionsId = useId();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [works, setWorks] = useState<readonly LibraryWork[]>([]);
  const [after, setAfter] = useState<WorkCursor | null>(null);
  const [next, setNext] = useState<WorkCursor | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Details>(null);
  const [draft, setDraft] = useState({title: '', collection: ''});
  const [saveTarget, setSaveTarget] = useState<LibraryWork | null>(null);
  const [revisions, setRevisions] = useState<readonly LibraryRevision[]>([]);
  const [before, setBefore] = useState<number | null>(null);
  const [older, setOlder] = useState<number | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<string | null>(null);

  const groups = new Map<string, LibraryWork[]>();
  for (const work of works) {
    const existing = groups.get(work.collection);
    if (existing) existing.push(work);
    else groups.set(work.collection, [work]);
  }

  async function run(operation: () => Promise<string | void>) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError(false);
    setMessage('');
    try { setMessage(await operation() ?? ''); }
    catch (cause) {
      setError(true);
      setMessage(cause instanceof Error ? cause.message : 'Не вдалося виконати дію з бібліотекою.');
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  async function loadWorks(cursor: WorkCursor | null) {
    const page = await library.listWorks(cursor);
    setWorks(page.entries);
    setAfter(cursor);
    setNext(page.next);
  }
  async function loadRevisions(work: LibraryWork, cursor: number | null) {
    const page = await library.listRevisions(work.documentId, cursor);
    setRevisions(page.entries);
    setBefore(cursor);
    setOlder(page.next);
    setRestoreTarget(null);
  }
  async function mutationFeedback(success: string, refresh = () => loadWorks(null)) {
    // The write is already committed; a failing refresh must not claim it failed
    // (or invite a second save over an already persisted revision).
    try { await refresh(); } catch { return `${success} Не вдалося оновити список.`; }
    return success;
  }

  function resetDetails() {
    setDetail(null);
    setSaveTarget(null);
    setRestoreTarget(null);
  }

  async function save(expected: LibraryWork | null, id: string) {
    if (currentId.current !== id) throw Error('Поточна робота змінилася. Повторіть збереження.');
    let saved = false;
    await saveCurrent(async (file, metadata) => {
      if (metadata.documentId !== id) throw Error('Поточна робота змінилася. Повторіть збереження.');
      await library.save(metadata, file, expected?.head ?? null, validateFile);
      saved = true;
    });
    if (!saved) throw Error('Збереження не завершено.');
    return mutationFeedback('Збережено нову ревізію.');
  }

  return <details ref={disclosure} className="header-menu local-library" onToggle={event => {
    if (!event.currentTarget.open) return;
    if (revealOpenError.current) { revealOpenError.current = false; return; }
    resetDetails();
    void run(() => loadWorks(null));
  }} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }} onKeyDown={event => {
    if (event.key !== 'Escape' || !event.currentTarget.open) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.open = false;
    trigger.current?.focus();
  }}>
    <summary ref={trigger} aria-label="Локальна бібліотека" title="Локальна бібліотека"><Icon name="library" /><span className="header-action-label" aria-hidden="true">Локальна бібліотека</span></summary>
    <div className="header-menu-content local-library-panel">
      <h2>Локальна бібліотека</h2>
      <p className="local-library-intro">Роботи зберігаються лише в цьому браузері. Для резервної копії експортуйте файл .nnlab.json.</p>
      <div className="local-library-buttons">
        <button type="button" className="button-primary" ref={saveButton} aria-disabled={busy} onClick={() => {
          if (active.current) return;
          resetDetails();
          void run(async () => {
            const expected = await library.readWork(documentId);
            if (currentId.current !== documentId) throw Error('Поточна робота змінилася. Повторіть збереження.');
            if (expected) setSaveTarget(expected);
            else return save(null, documentId);
          });
        }}>Зберегти поточну роботу</button>
        <button type="button" aria-disabled={busy} onClick={() => {
          if (active.current) return;
          resetDetails(); void run(() => loadWorks(null));
        }}>Оновити список</button>
      </div>
      {saveTarget?.documentId === documentId && <div className="local-library-confirm">
        <p>Додати поточну «{title}» до «{saveTarget.title}» після збереженої ревізії №{saveTarget.revisionCount}? Попередні ревізії залишаться в історії.</p>
        <div className="local-library-buttons">
          <button type="button" className="button-primary" disabled={busy} onClick={() => {
            saveButton.current?.focus();
            setSaveTarget(null);
            void run(() => save(saveTarget, documentId));
          }}>Додати ревізію</button>
          <button type="button" disabled={busy} onClick={() => {saveButton.current?.focus();setSaveTarget(null);}}>Скасувати</button>
        </div>
      </div>}
      {busy && <p role="status">Виконуємо дію…</p>}
      <p role={error ? 'alert' : 'status'}>{message}</p>
      {!works.length && !busy && !error && <p>Немає збережених робіт.</p>}
      {groups.size > 0 && <datalist id={collectionsId}>
        {[...groups.keys()].filter(Boolean).map(collection => <option key={collection} value={collection} />)}
      </datalist>}
      {[...groups].map(([collection, entries]) => <section key={collection} className="local-library-group">
        <h3>{collection || 'Без колекції'}</h3>
        <ul>{entries.map(work => <li key={work.documentId}>
          <button type="button" className="local-library-work" aria-expanded={selected === work.documentId}
            disabled={busy} onClick={() => {
              resetDetails();
              setSelected(selected === work.documentId ? null : work.documentId);
            }}>{work.title} · №{work.revisionCount}{work.documentId === documentId ? ' · поточна робота' : ''}</button>
          {selected === work.documentId && <div className="local-library-work-controls">
            <div className="local-library-buttons">
              <button type="button" disabled={busy} onClick={() => void run(async () => {
                const file = await library.readFile(work.documentId, work.head);
                if (!disclosure.current?.open || !trigger.current) return;
                disclosure.current.open = false;
                trigger.current.focus();
                 try { await openFile(file, work.title, trigger.current,work.documentId); }
                catch (error) {
                  // A thrown bridge failure has no file-controller dialog to
                  // show it; make the inline error visible again.
                  if (disclosure.current?.isConnected && !disclosure.current.open) {
                    revealOpenError.current = true;
                    disclosure.current.open = true;
                  }
                  throw error;
                }
              })}>Відкрити</button>
              <button type="button" disabled={busy} aria-expanded={detail === 'organize'} onClick={() => {
                setRestoreTarget(null);
                setDraft({title: work.title, collection: work.collection});
                setDetail(detail === 'organize' ? null : 'organize');
              }}>Назва й колекція</button>
              <button type="button" disabled={busy} aria-expanded={detail === 'copy'} onClick={() => {
                setRestoreTarget(null);
                setDraft({title: `${work.title.slice(0, 190)} — копія`, collection: work.collection});
                setDetail(detail === 'copy' ? null : 'copy');
              }}>Копіювати</button>
              <button type="button" disabled={busy} aria-expanded={detail === 'history'} onClick={() => {
                if (detail === 'history') { setDetail(null); return; }
                void run(async () => { await loadRevisions(work, null); setDetail('history'); });
              }}>Історія</button>
            </div>
            {(detail === 'organize' || detail === 'copy') && <form onSubmit={event => {
              event.preventDefault();
              void run(async () => {
                const name = draft.title.trim();
                if (!name) throw Error('Введіть назву роботи.');
                if (detail === 'organize') {
                  const collection=draft.collection.trim();
                  const patch={...(name!==work.title?{title:name}:{}),...(collection!==work.collection?{collection}:{})};
                  if(!Object.keys(patch).length){setDetail(null);return 'Немає змін назви чи колекції.';}
                  await library.organize(work.documentId,patch,work);
                  setDetail(null);
                  return mutationFeedback('Назву й колекцію збережено. Файли ревізій не змінено.');
                }
                const source = await library.readFile(work.documentId, work.head);
                // copyFile owns prepare(source) → remap → export; the backend
                // then validates the transformed bytes before the new-work CAS.
                 const copy = await copyFile(source, name,work.documentId);
                if (copy.documentId === work.documentId) throw Error('Копія потребує нового ID.');
                await library.save({documentId: copy.documentId, title: name}, copy.file, null, validateFile, draft.collection);
                setDetail(null);
                return mutationFeedback('Незалежну копію збережено.');
              });
            }}>
              <label>Назва в бібліотеці<input required maxLength={200} disabled={busy} value={draft.title}
                onChange={event => setDraft({...draft, title: event.target.value})} /></label>
              <label>Колекція<input list={collectionsId} maxLength={COLLECTION_TITLE_LIMIT} disabled={busy}
                placeholder="Без колекції" value={draft.collection} onChange={event => setDraft({...draft, collection: event.target.value})} /></label>
              <div className="local-library-buttons">
                <button className="button-primary" disabled={busy}>{detail === 'copy' ? 'Зберегти копію' : 'Зберегти назву й колекцію'}</button>
                <button type="button" disabled={busy} onClick={() => setDetail(null)}>Скасувати</button>
              </div>
            </form>}
            {detail === 'history' && <>
              <p>Відновлення додає нову збережену ревізію. Поточна робота не зміниться, доки ви явно не відкриєте її.</p>
              <ol>{revisions.map(revision => <li key={revision.revisionId}>
                <span>№{revision.number} · {date.format(revision.createdAt)}{revision.restoredFrom ? ' · відновлена' : ''}</span>
                {revision.revisionId === work.head ? <span> · остання збережена</span> :
                  <button type="button" disabled={busy} onClick={() => setRestoreTarget(revision.revisionId)}>Відновити №{revision.number}</button>}
                {restoreTarget === revision.revisionId && <div className="local-library-confirm">
                  <p>Додати вміст №{revision.number} після №{work.revisionCount}? Відновлену роботу потрібно відкрити окремо.</p>
                  <div className="local-library-buttons">
                    <button type="button" disabled={busy} onClick={() => {
                      setRestoreTarget(null);
                      void run(async () => {
                        const updated = await library.restore(work, revision.revisionId, validateFile);
                        return mutationFeedback('Збережену ревізію відновлено. Щоб застосувати її, натисніть «Відкрити».',
                          async () => { await loadWorks(after); await loadRevisions(updated, null); });
                      });
                    }}>Підтвердити відновлення</button>
                    <button type="button" disabled={busy} onClick={() => setRestoreTarget(null)}>Скасувати</button>
                  </div>
                </div>}
              </li>)}</ol>
              <div className="local-library-buttons">
                {before !== null && <button type="button" disabled={busy} onClick={() => void run(() => loadRevisions(work, null))}>Найновіші ревізії</button>}
                {older !== null && <button type="button" disabled={busy} onClick={() => void run(() => loadRevisions(work, older))}>Давніші ревізії</button>}
              </div>
            </>}
          </div>}
        </li>)}</ul>
      </section>)}
      <div className="local-library-buttons">
        {after && <button type="button" disabled={busy} onClick={() => { resetDetails(); void run(() => loadWorks(null)); }}>На початок списку</button>}
        {next && <button type="button" disabled={busy} onClick={() => { resetDetails(); void run(() => loadWorks(next)); }}>Наступні роботи</button>}
      </div>
    </div>
  </details>;
}
