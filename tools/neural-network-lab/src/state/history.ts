import type { LabDocument } from './document.ts';

export type History = Readonly<{
  past: readonly LabDocument[];
  future: readonly LabDocument[];
}>;

export function emptyHistory(): History { return { past: [], future: [] }; }

export function recordChange(history: History, before: LabDocument): History {
  return { past: [...history.past, before], future: [] };
}

export function stepHistory(history: History, current: LabDocument, direction: 'undo' | 'redo') {
  const source = direction === 'undo' ? history.past : history.future;
  const document = source.at(-1);
  if (!document) return null;
  const next: History = direction === 'undo'
    ? { past: history.past.slice(0, -1), future: [...history.future, current] }
    : { past: [...history.past, current], future: history.future.slice(0, -1) };
  return { document, history: next };
}
