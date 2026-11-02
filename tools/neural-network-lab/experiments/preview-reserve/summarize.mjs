import { readFile } from 'node:fs/promises';
const data=JSON.parse(await readFile(process.argv[2],'utf8'));
const median=xs=>{const a=xs.toSorted((a,b)=>a-b);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
const output=[];
for(const key of new Set(data.rows.map(r=>`${r.name}/${r.scenario}`))) {
 const rs=data.rows.filter(r=>`${r.name}/${r.scenario}`===key),b=rs.filter(r=>r.mode==='B');
 for(const mode of ['H','C']) {
  const a=rs.filter(r=>r.mode===mode),pairs=a.map(r=>[r,b.find(x=>x.repeat===r.repeat)]);
  const fail=[];
  for(const field of ['arrival','commit']) {
   if(median(pairs.map(([r,b])=>r[field]-b[field]))>Math.max(3,.1*median(b.map(r=>r[field]))))fail.push(`${field}-median`);
   if(pairs.some(([r,b])=>r[field]-b[field]>Math.max(12,.25*b[field])))fail.push(`${field}-tail`);
  }
  const cost=r=>Object.values(r.costs).reduce((s,v)=>s+v,0);
  if(median(pairs.map(([r,b])=>cost(r)-cost(b)))>3)fail.push('cost');
  output.push({key,mode,gain:median(a.map(r=>r.gain)),arrivalDelta:median(pairs.map(([r,b])=>r.arrival-b.arrival)),commitDelta:median(pairs.map(([r,b])=>r.commit-b.commit)),maxCommitDelta:Math.max(...pairs.map(([r,b])=>r.commit-b.commit)),resident:Math.max(...a.map(r=>r.residentBytes)),fail});
 }
}
console.log(JSON.stringify({environment:data.environment,rows:data.rows.length,summary:output},null,2));
