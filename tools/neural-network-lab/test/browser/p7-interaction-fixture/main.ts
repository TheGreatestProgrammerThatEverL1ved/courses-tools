import '../plot-fixture/main.tsx';
import { scheduleTone } from '../../../src/interaction/audio.ts';
import type { ToneSettings } from '../../../src/interaction/model.ts';

async function renderTone(settings:ToneSettings){
  const sampleRate=48000,context=new OfflineAudioContext(1,sampleRate/2,sampleRate);
  scheduleTone(context,settings,0.05);
  return Array.from((await context.startRendering()).getChannelData(0));
}
declare global { interface Window {__p7Tone:typeof renderTone} }
window.__p7Tone=renderTone;
