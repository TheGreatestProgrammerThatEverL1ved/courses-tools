// Run under a loopback-only network namespace; never touches existing recordings.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { reveal } from './disclosures.mjs';

const repo=resolve(import.meta.dirname,'../../../..');
const fixture=new URL('../fixtures/persistence/c2-interactive.nnlab.json',import.meta.url);
const c1=new URL('../fixtures/persistence/c1-demonstration.nnlab.json',import.meta.url);
const bytes=await readFile(fixture);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const cleanHead=execFileSync('git',['-C',repo,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
const scratch=await mkdtemp('/tmp/opencode/nnlab-p7-launchers.');
const recordings=join(scratch,'recordings');
const browser=await chromium.launch({executablePath:process.env.NNLAB_CHROMIUM||'/opt/google/chrome/chrome',headless:true});
async function freePort(){
  const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const {port}=server.address();await new Promise(resolve=>server.close(resolve));return port;
}
async function launcher(script,port,options,work){
  const address=`http://127.0.0.1:${port}`;
  const child=spawn(join(repo,script),[],{cwd:scratch,detached:true,env:{...process.env,...options,
    PORT:String(port),COURSE_TOOL:'neural-network-lab',NNLAB_PHYSICAL_PORT:String(port),NNLAB_PHYSICAL_HOST:'127.0.0.1',
    NNLAB_PHYSICAL_ARTIFACTS:recordings,npm_config_offline:'true',npm_config_registry:'http://127.0.0.1:9/',
  },stdio:['ignore','pipe','pipe']});
  const exited=once(child,'close');
  let log='';for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{log+=chunk;});
  try{
    let response;
    const until=Date.now()+90000;
    while(Date.now()<until&&child.exitCode===null){
      try{response=await fetch(address,{signal:AbortSignal.timeout(600)});if(response.ok)break;}catch{}
      await delay(150);
    }
    assert.ok(response?.ok,`${script} startup:\n${log}`);
    const html=await response.text();
    if(script==='start-harness.sh')assert.ok(html.includes(`content="${cleanHead}"`),html.slice(0,1000));
    else assert.ok(log.includes(`Git HEAD: ${cleanHead}`),log);
    assert.match(log,/Node.js v24\./);
    await work(address);
    console.log(`${script} PID=${child.pid} port=${port} HEAD=${cleanHead}`);
    return child.pid;
  }finally{
    try{process.kill(-child.pid,'SIGINT');}catch(error){if(error.code!=='ESRCH')throw error;}
    const result=await Promise.race([exited,delay(7000,undefined,{ref:false})]);
    if(!result){try{process.kill(-child.pid,'SIGTERM');}catch{}throw Error(`SIGINT timeout for ${script}\n${log}`);}
    await assert.rejects(fetch(address,{signal:AbortSignal.timeout(700)}),error=>error.cause?.code==='ECONNREFUSED');
  }
}
async function walk(address,phase){
  const page=await browser.newPage();
  try{
    let attempts=0;
    await page.context().route('**/*',route=>{
      if(route.request().url().startsWith(address+'/'))return route.continue();
      attempts++;return route.abort();
    });
    await page.addInitScript(()=>{
      window.__p7AudioStarts=0;
      const resume=AudioContext.prototype.resume;
      AudioContext.prototype.resume=function(){window.__p7AudioStarts++;return resume.call(this);};
    });
    await page.goto(address);
    if(phase==='c1'){
      assert.deepEqual(Buffer.from(await (await fetch(address+'/c1.nnlab.json')).arrayBuffer()),await readFile(c1));
      await page.getByText(/Демонстрацію C1 підготовлено/).waitFor();
    }
    if(phase==='c2')assert.deepEqual(Buffer.from(await (await fetch(address+'/c2.nnlab.json')).arrayBuffer()),bytes);
    const before=page.getByRole('dialog',{name:'Замінити незбережену роботу?'});
    await page.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles({name:'c2.nnlab.json',mimeType:'application/json',buffer:bytes});
    const opened=page.getByText('Демонстрацію відкрито.',{exact:true}).first();
    await Promise.race([opened.waitFor(),before.waitFor()]);
    if(await before.isVisible())await before.getByRole('button',{name:'Замінити',exact:true}).click();
    await opened.waitFor();
    await page.locator('.interaction-panel > details > summary').click();
    await page.getByRole('button',{name:/^Пуск анімації:/}).waitFor();
    await page.getByRole('button',{name:'Запустити ticker',exact:true}).waitFor();
    await page.getByRole('button',{name:'Відтворити тон',exact:true}).waitFor();
    await page.waitForFunction(()=>document.querySelector('.plot-panel')?.dataset.geometry==='accepted');
    const button=page.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true});
    await reveal(button);const downloading=page.waitForEvent('download');await button.click();
    const exported=await readFile(await(await downloading).path());
    assert.deepEqual(JSON.parse(exported),JSON.parse(bytes));
    assert.equal(await page.evaluate(()=>window.__p7AudioStarts),0);
    assert.equal(attempts,0);
    if(phase==='c1'){
      await page.locator('#performer').fill('automation');
      await page.locator('#device').fill('loopback namespace, not physical');
      await page.locator('#start').click();
      await page.locator('#stop').click();
      await page.locator('#save').click();
      await page.waitForFunction(()=>document.querySelector('#record-status')?.textContent.includes('.json'));
    }
  }finally{await page.close();}
}
try{
  const productPort=await freePort(),harnessPort=await freePort();
  const p=await launcher('start-server.sh',productPort,{},url=>walk(url,'product'));
  assert.notEqual(await launcher('start-server.sh',productPort,{},url=>walk(url,'product')),p);
  const h=await launcher('start-harness.sh',harnessPort,{NNLAB_PHYSICAL_SCENE:'c1'},url=>walk(url,'c1'));
  const saved=await readdir(recordings);assert.equal(saved.length,1);
  const initial=await readFile(join(recordings,saved[0]));
  assert.notEqual(await launcher('start-harness.sh',harnessPort,{NNLAB_PHYSICAL_SCENE:'c2'},url=>walk(url,'c2')),h);
  assert.deepEqual(await readdir(recordings),saved);
  assert.equal(sha(await readFile(join(recordings,saved[0]))),sha(initial));
  assert.equal(sha(await readFile(fixture)),sha(bytes));
  console.log(`C2 file sha256 ${sha(bytes)}; isolated automated recording sha256 ${sha(initial)}; ports released and reused.`);
}finally{
  await browser.close();
  await rm(scratch,{recursive:true,force:true});
}
