import type { LabDocument } from './document.ts';
import type { ResourceAsset } from '../resources/store.ts';

type Entry=Readonly<{document:LabDocument;resources:readonly ResourceAsset[];restoreSources:readonly string[]}>;

export type History = Readonly<{
  past: readonly Entry[];
  future: readonly Entry[];
}>;

export function emptyHistory(): History { return { past: [], future: [] }; }

export function recordChange(history: History, document: LabDocument, resources:readonly ResourceAsset[],restoreSources: readonly string[] = [],coalesce=false): History {
  if(coalesce&&history.past.length){
    const previous=history.past.at(-1)!;
    return {past:[...history.past.slice(0,-1),{...previous,restoreSources:[...new Set([...previous.restoreSources,...restoreSources])]}],future:[]};
  }
  return {past:[...history.past,{document,resources,restoreSources}],future:[]};
}

/** The MathLive source editor owns its own undo lane. Once it authors a new
 * source, no older document command may overwrite that source on Undo/Redo. */
export function protectAuthoredSource(history:History,id:string):History{
  const protect=(entries:readonly Entry[])=>entries.some(entry=>entry.restoreSources.includes(id))
    ?entries.map(entry=>entry.restoreSources.includes(id)?{...entry,restoreSources:entry.restoreSources.filter(source=>source!==id)}:entry)
    :entries;
  const past=protect(history.past),future=protect(history.future);
  return past===history.past&&future===history.future?history:{past,future};
}

export function stepHistory(history: History, document: LabDocument, resources:readonly ResourceAsset[],direction: 'undo' | 'redo') {
  const entry=(direction==='undo'?history.past:history.future).at(-1);
  if(!entry)return null;
  const current={document,resources,restoreSources:entry.restoreSources};
  const next: History = direction === 'undo'
    ? { past: history.past.slice(0,-1), future:[...history.future,current] }
    : { past: [...history.past,current], future:history.future.slice(0,-1) };
  return {...entry,history:next};
}

// A tiny compressed image may decode into a large bitmap; history only
// retains immutable compressed bytes, never URL leases or decoded surfaces.
// The budget includes current plus past (new commands already clear future);
// Undo/Redo only repartitions the same set of immutable Blobs.
export function boundResourceHistory(history:History,current:readonly ResourceAsset[],budget=64*1024*1024):History{
  if(!current.length&&!history.past.at(-1)?.resources.length)return history;
  const seen=new Set<Blob>();
  let retained=0;
  function count(resources:readonly ResourceAsset[]){
    for(const asset of resources)if(!seen.has(asset.blob)){seen.add(asset.blob);retained+=asset.byteLength;}
  }
  count(current);
  for(let i=history.past.length-1;i>=0;i--){
    // Consecutive non-image changes share the exact same resource array.
    const resources=history.past[i].resources;
    if(resources===history.past[i+1]?.resources)continue;
    count(resources);
    if(retained>budget)return {past:history.past.slice(i+1),future:history.future};
  }
  return history;
}
