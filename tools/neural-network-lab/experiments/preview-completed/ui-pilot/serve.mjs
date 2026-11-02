import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { servePhysical } from '../../../test/browser/serve-physical.mjs';
import { pilotPlugin } from './plugin.mjs';
export async function manifest() {
  const root=execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
  const sources={};
  async function visit(path) {
    for(const item of (await readdir(join(root,path),{withFileTypes:true})).toSorted((a,b)=>a.name.localeCompare(b.name))) {
      const file=path+'/'+item.name;if(item.isDirectory())await visit(file);
      else if(!file.endsWith('.md'))sources[file]=createHash('sha256').update(await readFile(join(root,file))).digest('hex');
    }
  }
  for(const path of ['tools/neural-network-lab/src','tools/neural-network-lab/experiments/preview-completed','tools/neural-network-lab/test/browser/physical-fixture','tools/neural-network-lab/test/browser/plot-fixture'])await visit(path);
  for(const file of ['package-lock.json','package.json','tools/neural-network-lab/vite.config.ts','tools/neural-network-lab/test/browser/serve-physical.mjs'])
    sources[file]=createHash('sha256').update(await readFile(join(root,file))).digest('hex');
  return {head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),sourceHash:createHash('sha256').update(JSON.stringify(sources)).digest('hex'),sources,policy:'G2 centered spans x2/x3 / G1-R control',defaultMode:'B'};
}
export async function servePilot(options={}) {
  const metadata=await manifest(),sourceOverrides={};
  if(options.baselineRef) {
    if(!/^[0-9a-f]{40}$/.test(options.baselineRef))throw Error('full baseline SHA required');
    const root=execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
    for(const relative of ['controller.ts','ui-pilot/adapter.ts']) {
      const file='tools/neural-network-lab/experiments/preview-completed/'+relative;
      const source=execFileSync('git',['show',options.baselineRef+':'+file],{encoding:'utf8'});
      sourceOverrides[join(root,file)]=source;metadata.sources[file]=createHash('sha256').update(source).digest('hex');
    }
    metadata.baselineRef=options.baselineRef;
    metadata.sourceHash=createHash('sha256').update(JSON.stringify(metadata.sources)).digest('hex');
  }
  metadata.policy=options.baselineRef?'correctness-fixed G1-R baseline / shared observer':'G1-R minimal/full diagnostics';
  const server=await servePhysical({...options,vitePlugins:[pilotPlugin(metadata,sourceOverrides)],
    validateReport:report=>report.pilotBuild?.sourceHash===metadata.sourceHash&&['B','G1-R','G2×2','G2×3'].includes(report.initialMode)});
  return {...server,metadata};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const pilot=await servePilot({host:process.env.NNLAB_PHYSICAL_HOST||'127.0.0.1',port:Number(process.env.NNLAB_PHYSICAL_PORT||4175),
    artifacts:process.env.NNLAB_PHYSICAL_ARTIFACTS});
  console.log(JSON.stringify({origin:pilot.origin,head:pilot.head,sourceHash:pilot.metadata.sourceHash,artifacts:pilot.artifacts}));
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await pilot.close();process.exit(0);});
}
