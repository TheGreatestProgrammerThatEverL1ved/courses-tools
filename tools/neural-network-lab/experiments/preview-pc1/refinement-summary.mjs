import { readFile } from 'node:fs/promises';
export function summarize(r) {
  const med=a=>{a=[...a].sort((a,b)=>a-b);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
  const fmt=a=>`${med(a).toFixed(2)} [${Math.min(...a).toFixed(2)}–${Math.max(...a).toFixed(2)}]`;
  const cost=x=>Object.values(x.costs).reduce((a,b)=>a+b,0)+['snapshot','accounting','post','gate'].reduce((a,k)=>a+x.metrics[k],0);
  const table=[], decisions=[];
  for(const name of new Set(r.rows.map(x=>x.name))) {
    const b=r.rows.filter(x=>x.name===name&&x.mode==='B');
    for(const mode of ['B','control','coverage']) {
      const a=r.rows.filter(x=>x.name===name&&x.mode===mode);
      const delta=k=>a.map((x,i)=>x[k]-b[i][k]);
      table.push({name,mode,arrival:fmt(a.map(x=>x.arrival)),commit:fmt(a.map(x=>x.finalCommit)),blank:fmt(a.map(x=>x.blank)),blankFraction:fmt(a.map(x=>x.blankFraction)),cost:fmt(a.map(cost)),
        arrivalDelta:fmt(delta('arrival')),commitDelta:fmt(delta('finalCommit')),losses:a.reduce((s,x)=>s+x.losses,0),
        progressFrames:a.map(x=>x.frames.filter(f=>f.phase==='progress').length),
        attempts:a.map(x=>x.metrics.attempts)});
      if(mode!=='coverage') continue;
      const failures=[];
      for(const k of ['arrival','finalCommit']) {
        if(med(delta(k))>Math.max(3,.1*med(b.map(x=>x[k])))) failures.push(`${k}: median regression`);
        if(a.some((x,i)=>x[k]-b[i][k]>Math.max(12,.25*b[i][k]))) failures.push(`${k}: tail regression`);
      }
      if(med(a.map((x,i)=>cost(x)-cost(b[i])))>3) failures.push('cost regression');
      if(a.some(x=>x.losses)) failures.push('coverage loss');
      if(name==='line' && med(b.map(x=>x.blank))-med(a.map(x=>x.blank))<8
        && med(b.map(x=>x.blankFraction))-med(a.map(x=>x.blankFraction))<.25) failures.push('insufficient blank reduction');
      decisions.push({name,failures});
    }
  }
  return {table,decisions,numericThresholdsPass:decisions.every(x=>!x.failures.length)};
}
for(const path of process.argv.slice(2)) {
  const r=JSON.parse(await readFile(path,'utf8'));
  console.log(JSON.stringify({path,...summarize(r)},null,2));
}
