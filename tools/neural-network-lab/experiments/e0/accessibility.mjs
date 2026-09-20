import { network } from './network-fixture.mjs';

export function setupAccessibility(getNetwork = () => ({weight:5,activation:'sigmoid'})) {
  const control=document.querySelector('#trace-x'), info=document.querySelector('#trace-info');
  let audio=null, oscillator=null, gain=null, disposed=false;
  const state={playing:false,x:0,y:network(0).y,frequency:220};
  function update() {
    const current=getNetwork();
    state.x=Number(control.value); state.y=network(state.x,{weight:current.weight,activation:current.activation}).y;
    // Обмежується тільки звукове відображення; числове значення не змінюється.
    state.frequency=220*2**Math.max(-3,Math.min(3,state.y));
    info.textContent=`Крива y. x=${state.x.toFixed(2)}, y=${state.y.toFixed(6)}`;
    if(oscillator) oscillator.frequency.setValueAtTime(state.frequency,audio.currentTime);
  }
  control.oninput=update;
  document.querySelector('#trace-play').onclick=async()=>{
    if(disposed) return;
    if(!audio) audio=new AudioContext(); await audio.resume();
    if(disposed) return;
    if(!oscillator) {
      oscillator=audio.createOscillator(); gain=audio.createGain(); gain.gain.value=.05;
      oscillator.connect(gain).connect(audio.destination); oscillator.start();
    }
    state.playing=true; update();
  };
  const stop=()=>{oscillator?.stop();oscillator?.disconnect();gain?.disconnect();oscillator=null;gain=null;state.playing=false;};
  document.querySelector('#trace-stop').onclick=stop;
  const onKeyDown=e=>{if(e.key==='Escape')stop();};
  control.addEventListener('keydown',onKeyDown);
  update();
  return {state,stop,update,async waveform() {
    const context=new OfflineAudioContext(1,4410,44100),o=context.createOscillator(),g=context.createGain();
    o.frequency.value=state.frequency;g.gain.value=.05;o.connect(g).connect(context.destination);o.start();
    const buffer=await context.startRendering(),samples=buffer.getChannelData(0);
    let energy=0,crossings=0;
    for(let i=1;i<samples.length;i++){energy+=samples[i]**2;if(samples[i-1]<=0&&samples[i]>0)crossings++;}
    return {rms:Math.sqrt(energy/samples.length),measuredHz:crossings*10,expectedHz:state.frequency};
  }, async dispose(){
    if(disposed)return;
    disposed=true;stop();
    control.oninput=null;
    control.removeEventListener('keydown',onKeyDown);
    document.querySelector('#trace-play').onclick=null;
    document.querySelector('#trace-stop').onclick=null;
    if(audio?.state!=='closed')await audio?.close();
  }};
}
