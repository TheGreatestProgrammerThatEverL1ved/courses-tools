import type { LabDocument } from './document.ts';

export type History = Readonly<{
  past: readonly LabDocument[];
  future: readonly LabDocument[];
  pastSources?: readonly (readonly string[])[];
  futureSources?: readonly (readonly string[])[];
}>;

export function emptyHistory(): History { return { past: [], future: [] }; }

export function recordChange(history: History, before: LabDocument, restoreSources: readonly string[] = []): History {
  return { past: [...history.past, before], future: [],
    ...((history.pastSources||restoreSources.length)?{pastSources:[...(history.pastSources??history.past.map(()=>[])),restoreSources],futureSources:[]}:{}),
  };
}

export function stepHistory(history: History, current: LabDocument, direction: 'undo' | 'redo') {
  const source = direction === 'undo' ? history.past : history.future;
  const document = source.at(-1);
  if (!document) return null;
  const restoreSources=(direction==='undo'?history.pastSources:history.futureSources)?.at(-1)??[];
  const extra=history.pastSources||history.futureSources?direction==='undo'
    ? {pastSources:history.pastSources?.slice(0,-1)??[],futureSources:[...(history.futureSources??history.future.map(()=>[])),restoreSources]}
    : {pastSources:[...(history.pastSources??history.past.map(()=>[])),restoreSources],futureSources:history.futureSources?.slice(0,-1)??[]}:{};
  const next: History = direction === 'undo'
    ? { past: history.past.slice(0, -1), future: [...history.future, current],...extra }
    : { past: [...history.past, current], future: history.future.slice(0, -1),...extra };
  return { document, history: next, restoreSources };
}
