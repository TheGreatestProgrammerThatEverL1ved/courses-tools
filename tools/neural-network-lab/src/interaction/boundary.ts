// Store-scoped, synchronous lifecycle fence. Playback flags never belong to
// the document or to a file. No module-global active player or DOM event.
const listeners=new WeakMap<object,Set<()=>void>>();
const holds=new WeakMap<object,Set<object>>();
export function onPauseWorkPlayback(store:object,callback:()=>void):()=>void{
  let group=listeners.get(store);
  if(!group){group=new Set();listeners.set(store,group);}
  group.add(callback);
  return ()=>group.delete(callback);
}
export function pauseWorkPlayback(store:object):void{
  for(const callback of listeners.get(store)??[])callback();
}
export function holdWorkPlayback(store:object):()=>void{
  let leases=holds.get(store);
  if(!leases){leases=new Set();holds.set(store,leases);}
  const token={};leases.add(token);pauseWorkPlayback(store);
  return ()=>leases.delete(token);
}
export function workPlaybackHeld(store:object):boolean{return !!holds.get(store)?.size;}
