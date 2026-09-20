import { artifact, prepareArtifacts } from './artifacts.mjs';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
export async function checkAccessibility(page,context) {
  await prepareArtifacts();
  const initial=await page.evaluate(()=>window.e0.accessibility.state);
  assert.equal(initial.playing,false);
  // Клавіатурний шлях від математичного поля до звукового дослідження.
  await page.locator('math-field').focus();
  await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'parse');
  const pointBefore=await page.evaluate(()=>window.e0.plot.pointValue());
  await page.evaluate(()=>window.e0.plot.point.rendNode.focus());await page.keyboard.press('ArrowRight');
  const pointAfter=await page.evaluate(()=>window.e0.plot.pointValue());assert.ok(pointAfter.x>pointBefore.x);
  const boxBefore=await page.evaluate(()=>window.e0.plot.board.getBoundingBox());
  await page.keyboard.press('Shift+ArrowRight');
  const boxAfter=await page.evaluate(()=>window.e0.plot.board.getBoundingBox());assert.notDeepEqual(boxAfter,boxBefore);
  await page.locator('#trace-x').focus(); await page.keyboard.press('ArrowRight');
  assert.match(await page.locator('#trace-info').innerText(),/x=0.10/);
  // R3 залишив на площині Identity: доступний текст і звук читають ту саму модель.
  assert.equal(await page.evaluate(()=>window.e0.accessibility.state.y),10);
  await page.locator('#trace-play').focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(()=>window.e0.accessibility.state.playing);
  await page.locator('#trace-x').focus(); await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>window.e0.accessibility.state.playing),false);
  const waveform=await page.evaluate(()=>window.e0.accessibility.waveform());
  assert.ok(waveform.rms>.03&&waveform.rms<.04); assert.ok(Math.abs(waveform.measuredHz-waveform.expectedHz)<11);
  const cdp=await context.newCDPSession(page);await cdp.send('Accessibility.enable');
  const ax=await cdp.send('Accessibility.getFullAXTree');
  const names=ax.nodes.map(n=>n.name?.value).filter(Boolean);
  assert.ok(names.includes('Математичний вираз'));
  assert.ok(names.includes('Експериментальна координатна площина'));
  assert.ok(names.some(n=>n.includes('Крива y. x=0.10')));
  // Реальне CSS-масштабування 200%; це не заявляється як native browser zoom/AT test.
  await page.evaluate(()=>document.documentElement.style.zoom='2');
  await page.locator('#trace-x').focus();await page.keyboard.press('ArrowRight');
  assert.match(await page.locator('#trace-info').innerText(),/x=0.20/);
  const bounds=await page.locator('#trace-x').boundingBox();assert.ok(bounds.width>0&&bounds.height>0);
  await page.screenshot({path:artifact('r4-200-percent.png').pathname,fullPage:true});
  await page.evaluate(()=>document.documentElement.style.zoom='1');
  const mathlive=await page.evaluate(()=>({speech:window.e0.field.getValue('spoken-text'),mathML:window.e0.field.getValue('math-ml')}));
  await writeFile(artifact('r4-ax.json'),JSON.stringify(ax,null,2));
  await page.evaluate(()=>window.e0.accessibility.dispose());
  return {waveform,mathlive,keyboardPoint:{before:pointBefore,after:pointAfter},keyboardPan:{before:boxBefore,after:boxAfter},axNodes:ax.nodes.length,cssZoom:2,nativeBrowserZoom:'unverified',screenReader:'unverified; AX tree is not a screen reader',physicalAudio:'unverified'};
}
