import { readFile } from 'node:fs/promises';
const r=JSON.parse(await readFile(process.argv[2],'utf8'));
const med=a=>{a=a.filter(x=>x!==null).sort((a,b)=>a-b);return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null;};
const fmt=a=>a.some(x=>x!==null)?`${med(a).toFixed(2)} [${Math.min(...a.filter(x=>x!==null)).toFixed(2)}–${Math.max(...a.filter(x=>x!==null)).toFixed(2)}]`:'—';
console.log(r.environment);
console.log('| Fixture | B final ms | P final ms | Paired Δ ms | Перша видима порція ms | rAF до final | Втрата B при першій порції | Safe swap ms |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
for(const name of new Set(r.rows.map(x=>x.name))) {
 const b=r.rows.filter(x=>x.name===name&&!x.cap),p=r.rows.filter(x=>x.name===name&&x.cap);
 console.log(`| ${name} | ${fmt(b.map(x=>x.arrival))} | ${fmt(p.map(x=>x.arrival))} | ${fmt(p.map((x,i)=>x.arrival-b[i].arrival))} | ${fmt(p.map(x=>x.first))} | ${fmt(p.map(x=>x.framesBeforeFinal))} | ${p.filter(x=>x.firstRegression).length}/6 | ${fmt(p.map(x=>x.safeSwap))} |`);
 console.log(`<!-- ${name}: preparation B/P ${fmt(b.map(x=>x.metrics.preparation))} / ${fmt(p.map(x=>x.metrics.preparation))}; snapshot ${fmt(p.map(x=>x.metrics.snapshot))}; post ${fmt(p.map(x=>x.metrics.post))}; accounting ${fmt(p.map(x=>x.metrics.accounting))}; validation ${fmt(p.map(x=>x.validation))}; geometryBytes ${fmt(p.map(x=>x.metrics.geometryBytes))}; envelopeBytes ${fmt(p.map(x=>x.metrics.envelopeBytes))}; messages ${fmt(p.map(x=>x.msgs+1))} -->`);
}
console.log('Final statuses', [...new Set(r.rows.map(x=>x.name))].map(name=>({name,statuses:r.rows.filter(x=>x.name===name).map(x=>x.status)})));
for(const cap of [1,2,4]) for(const byteCap of [2000,2e6]) {
 const a=r.caps.filter(x=>x.cap===cap&&x.byteCap===byteCap);
 console.log({cap,byteCap,final:fmt(a.map(x=>x.arrival)),first:fmt(a.map(x=>x.first)),emissions:a.map(x=>x.metrics.emissions),geometry:a.map(x=>x.metrics.geometryBytes)});
}
console.log({held:r.held.metrics,cancel:r.sequence.map(x=>x.cancelLatency),heap:[r.heapBefore,r.heapAfter]});
