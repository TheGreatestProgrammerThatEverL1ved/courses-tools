// Test-only, passive observation. No preventDefault/stopPropagation, input
// synthesis, capture calls, production helper imports or store writes.
import { recordingPolicy } from './policy.ts';

export function boundedRecorder<T>(limit = recordingPolicy.maxEvents) {
  const entries: T[] = [];
  let dropped = 0;
  return { entries, get dropped() { return dropped; },
    add(entry: T) { if (entries.length < limit) { entries.push(entry); return true; } dropped++; return false; } };
}

export function observeInput(target: EventTarget, receive: (event: Event, prevented: () => boolean) => void,
  boundaryTarget?: EventTarget | null) {
  const types = ['wheel', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel',
    'gotpointercapture', 'lostpointercapture', 'gesturestart', 'gesturechange', 'gestureend',
    'click', 'input', 'change', 'scroll', 'resize', 'blur', 'visibilitychange', 'keydown', 'keyup'];
  const boundaries = ['mouseenter', 'mouseleave'];
  const listen = (event: Event) => receive(event, () => event.defaultPrevented);
  for (const type of types) target.addEventListener(type, listen, { capture: true, passive: true });
  for (const type of boundaries) boundaryTarget?.addEventListener(type, listen, { capture: true, passive: true });
  return () => {
    for (const type of types) target.removeEventListener(type, listen, true);
    for (const type of boundaries) boundaryTarget?.removeEventListener(type, listen, true);
  };
}


/** Bounded canonical content trace. Viewport/selection/history live in states;
 * unchanged content during pan is not retained again. UTF-16 units bound text. */
export function canonicalRecorder(maxEntries:number=recordingPolicy.maxCanonicalEntries,maxUnits:number=recordingPolicy.maxCanonicalUnits){
 const entries:{at:number;epoch:number;json:string}[]=[];let units=0,dropped=0,lastEpoch=-1,lastJson='';
 return {entries,get units(){return units;},get dropped(){return dropped;},
  add(at:number,epoch:number,json:string){
   if(epoch===lastEpoch&&json===lastJson)return true;
   if(entries.length>=maxEntries||units+json.length>maxUnits){dropped++;return false;}
   entries.push({at,epoch,json});units+=json.length;lastEpoch=epoch;lastJson=json;return true;
  }};
}
