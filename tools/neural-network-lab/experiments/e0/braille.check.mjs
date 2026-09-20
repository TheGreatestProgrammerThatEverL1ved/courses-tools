import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { withBrowser } from './browser-session.mjs';
import { artifact, prepareArtifacts } from './artifacts.mjs';
await prepareArtifacts();
await withBrowser(async ({ browser, server }) => {
  const context = await browser.newContext(), page=await context.newPage();
  const errors=[],blocked=[],httpErrors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',message=>{if(message.type()==='error')console.log('MathCAT console:',message.text());});
  page.on('response',response=>{if(response.status()>=400)httpErrors.push({status:response.status(),url:response.url()});});
  await context.route('**/*',route=>{
    if(!route.request().url().startsWith(server.url)) {blocked.push(route.request().url());return route.abort();}
    return route.continue();
  });
  await page.goto(`${server.url}/MathCATDemo/`);
  await page.waitForSelector('#mathml-input');
  await page.locator('#Off').check();
  const fixtures=[
    ['linear','<math><mi>x</mi><mo>+</mo><mn>1</mn><mo>=</mo><mn>2</mn></math>'],
    ['fraction','<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>'],
    ['script-root','<math><msup><mi>x</mi><mn>2</mn></msup><mo>+</mo><msqrt><mi>x</mi></msqrt></math>']
  ];
  const results=[];
  for(const code of ['Nemeth','UEB']) {
    await page.locator('#braille_code').selectOption(code);
    for(const [name,mathml] of fixtures) {
      await page.locator('#mathml-input').fill(mathml);
      const before=await page.locator('#braille').innerText();
      await page.locator('#render-button').click();
      try {await page.waitForFunction(previous=>document.querySelector('#braille').textContent!==previous,before,{timeout:5000});}
      catch(error){console.log({errors,blocked});throw error;}
      const braille=await page.locator('#braille').innerText();
      assert.match(braille,/[\u2800-\u28ff]/);
      results.push({code,name,mathml,braille,speech:await page.locator('#speech').inputValue()});
    }
  }
  const report={results,blocked,errors,httpErrors,title:await page.locator('h1').innerText()};
  assert.equal(results.find(r=>r.code==='Nemeth'&&r.name==='fraction').braille,'⠹⠂⠌⠆⠼');
  assert.equal(results.find(r=>r.code==='UEB'&&r.name==='fraction').braille,'⠼⠁⠌⠃');
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);assert.deepEqual(httpErrors,[]);
  await writeFile(artifact('braille.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  await context.close();
}, { build: new URL('./artifacts/mathcat-local/', import.meta.url) });
