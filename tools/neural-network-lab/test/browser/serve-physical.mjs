// Local-only physical acceptance fixture. Does not serve repository files.
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir, homedir, networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import config from '../../vite.config.ts';
import { createToolServer } from '../../../../server.mjs';
import { recordingPolicy } from './physical-fixture/policy.ts';

export async function servePhysical({ host = '127.0.0.1', port = 4173, scene = false, vitePlugins = [], validateReport = () => true,
  artifacts = process.env.NNLAB_PHYSICAL_ARTIFACTS || join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'courses-tools/nnlab-e29i-sessions') } = {}) {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-physical-'));
  const token = randomBytes(24).toString('hex');
  let server;
  try {
    const c2=scene==='c2',route=c2?'/c2.nnlab.json':'/c1.nnlab.json';
    const demonstration=scene?await readFile(new URL(c2?'../fixtures/persistence/c2-interactive.nnlab.json':'../fixtures/persistence/c1-demonstration.nnlab.json',import.meta.url)):undefined;
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: import.meta.dirname, encoding: 'utf8' }).trim();
    await mkdir(artifacts, { recursive: true });
    await build({ ...config, configFile: false, root: resolve(import.meta.dirname, 'physical-fixture'), logLevel: 'warn',
      plugins: [...config.plugins, ...vitePlugins, { name: 'physical-session', transformIndexHtml: () => [
        { tag: 'meta', attrs: { name: 'physical-build', content: head }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'physical-token', content: token }, injectTo: 'head' },...(scene?[{tag:'meta',attrs:{name:c2?'physical-c2':'physical-scene',content:route},injectTo:'head'}]:[])] }],
      build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } });
    server = await createToolServer({ tool: 'fixture', toolsDirectory: temporary });
    const [staticHandler] = server.listeners('request'); server.removeAllListeners('request');
    server.on('request', async (req, res) => {
      if(req.url===route&&demonstration){res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename=${c2?'C2':'C1'}.nnlab.json`}).end(demonstration);return;}
      if (req.url !== '/__physical') return staticHandler(req, res);
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json'
        || req.headers.origin !== `http://${req.headers.host}`) { res.writeHead(403).end(); return; }
      try {
        let size = 0; const parts = [];
        for await (const chunk of req) {
          size += chunk.length; if (size > recordingPolicy.maxReportBytes) { res.writeHead(413).end(); return; } parts.push(chunk);
        }
        const report = JSON.parse(Buffer.concat(parts).toString());
        if (report.token !== token || report.schema !== 'nnlab-physical-v1'
          || report.build !== head || !Array.isArray(report.events) || report.events.length > recordingPolicy.maxEvents
          || !Array.isArray(report.states) || report.states.length > recordingPolicy.maxStates
          || (report.canonical!==undefined&&(!Array.isArray(report.canonical)||report.canonical.length>recordingPolicy.maxCanonicalEntries||report.canonical.some(e=>typeof e?.json!=='string')||report.canonical.reduce((sum,e)=>sum+e.json.length,0)>recordingPolicy.maxCanonicalUnits)) || !validateReport(report)) { res.writeHead(400).end(); return; }
        delete report.token;
        const name = `${Date.now()}-${randomBytes(4).toString('hex')}.json`;
        await writeFile(join(artifacts, name), JSON.stringify(report, null, 2), { flag: 'wx' });
        console.log(JSON.stringify({recorded:name,build:head,bytes:size,at:new Date().toISOString()}));
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(name);
      } catch { if (!res.headersSent) res.writeHead(400).end(); }
    });
    server.listen(port, host); await once(server, 'listening');
    return { server, head, artifacts, temporary, origin: `http://${host}:${server.address().port}`,
      async close() { try {server.closeAllConnections(); await new Promise(resolve => server.close(resolve));}
        finally {await rm(temporary, { recursive: true, force: true });} } };
  } catch (error) {
    if(server){server.closeAllConnections();await new Promise(resolve=>server.close(()=>resolve()));}
    await rm(temporary, { recursive: true, force: true }); throw error;
  }
}
/** Interface enumeration is advisory: a listening server still has a local URL. */
export function physicalAddresses(host, port, interfaces = networkInterfaces) {
  let warning='',addresses=[];
  if(host==='0.0.0.0'||host==='::') {
    try { addresses=Object.values(interfaces()).flat().filter(i=>i?.family==='IPv4'&&!i.internal).map(i=>i.address); }
    catch { warning='Перелік мережевих інтерфейсів недоступний. LAN-адресу знайдіть у налаштуваннях мережі ОС або командою hostname -I; відкрийте http://<LAN-IP>:'+port+'.'; }
    addresses=[host==='::'?'[::1]':'127.0.0.1',...addresses];
  } else addresses=[host.includes(':')?`[${host}]`:host];
  return {urls:[...new Set(addresses)].map(address=>`http://${address}:${port}`),warning};
}
export async function startPhysical(options={}, {interfaces=networkInterfaces,log=console.log}={}) {
  const host=options.host??'127.0.0.1';
  const harness=await servePhysical({...options,host});
  try {
    const {urls,warning}=physicalAddresses(host,harness.server.address().port,interfaces);
    log(JSON.stringify({origin:harness.origin,head:harness.head,artifacts:harness.artifacts,urls}));
    log(`Harness готовий: ${urls.join(' · ')}\nЗупинка: Ctrl+C. Записи: ${harness.artifacts}`);
    if(warning)log(warning);
    return harness;
  }catch(error){await harness.close();throw error;}
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const harness = await startPhysical({ host: process.env.NNLAB_PHYSICAL_HOST || '127.0.0.1',
    port: Number(process.env.NNLAB_PHYSICAL_PORT || 4173),scene:process.env.NNLAB_PHYSICAL_SCENE==='c2'?'c2':process.env.NNLAB_PHYSICAL_SCENE==='c1' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await harness.close(); process.exit(0); });
}
