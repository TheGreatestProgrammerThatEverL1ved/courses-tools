import { clipSegments } from '../../src/plot/clip.ts';
import { isViewport } from '../../src/plot/sampling/contract.ts';
export const bytes = value => JSON.stringify(value).length*2;
export const scales = v => [v.width/(v.xMax-v.xMin),v.height/(v.yMax-v.yMin)];
export function halo(v) {
  const dx=(v.xMax-v.xMin)/2,dy=(v.yMax-v.yMin)/2;
  const h={...v,xMin:v.xMin-dx,xMax:v.xMax+dx,yMin:v.yMin-dy,yMax:v.yMax+dy,width:v.width*2,height:v.height*2};
  return isViewport(h)?h:undefined;
}
export function intervals(segments) {
  const out=[];
  for(const [a,b] of segments.filter(s=>s.length>1).map(s=>[s[0][0],s.at(-1)[0]]).sort((a,b)=>a[0]-b[0])) {
    const last=out.at(-1);if(last&&a<=last[1])last[1]=Math.max(last[1],b);else out.push([a,b]);
  }
  return out;
}
export const length = rs => rs.reduce((sum,[a,b])=>sum+b-a,0);
export class Reserve {
  entries=[]; generation=0; key=''; accountingMs=0;
  copyMs=0;
  constructor(public mode,public cap=2e6) {}
  fence(key='') {this.entries=[];this.key=key;this.generation++;}
  insert(entry,key,generation) {
    if(key!==this.key||generation!==this.generation)return false;
    const started=performance.now(),size=bytes(entry);this.accountingMs+=performance.now()-started;if(size>this.cap)return false;
    if(this.mode==='H')this.entries=[];
    this.entries.push({...entry,size});
    while(this.entries.length>3||this.resident()>this.cap)this.entries.shift();
    return true;
  }
  resident(){return this.entries.reduce((s,e)=>s+e.size,0);}
  project(v) {
    const target=scales(v);
    return this.entries.filter(e=>scales(e.viewport).every((s,i)=>s>=target[i]))
      .flatMap(e=>clipSegments(e.segments,v));
  }
}
