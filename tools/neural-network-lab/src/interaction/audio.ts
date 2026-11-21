import { copyTone } from './model.ts';
import type { ToneSettings } from './model.ts';

export function scheduleTone(context:BaseAudioContext,input:ToneSettings,at=context.currentTime){
  const tone=copyTone(input),oscillator=context.createOscillator(),gain=context.createGain();
  const end=at+tone.duration,edge=Math.min(0.005,tone.duration/4);
  let disconnected=false;
  function disconnect(){
    if(disconnected)return;
    disconnected=true;oscillator.onended=null;oscillator.disconnect();gain.disconnect();
  }
  try{
    oscillator.type=tone.waveform;
    oscillator.frequency.setValueAtTime(tone.frequency,at);
    gain.gain.setValueAtTime(0,at);
    gain.gain.linearRampToValueAtTime(tone.volume,at+edge);
    gain.gain.setValueAtTime(tone.volume,end-edge);
    gain.gain.linearRampToValueAtTime(0,end);
    oscillator.connect(gain);gain.connect(context.destination);
    oscillator.start(at);oscillator.stop(end);
  }catch(error){disconnect();throw error;}
  return {oscillator,disconnect,stop(){
    if(!disconnected){try{oscillator.stop();}catch{/* already ended */}finally{disconnect();}}
  }};
}

export function createTonePlayer(makeContext=()=>new AudioContext()){
  let generation=0,disposed=false,context:AudioContext|undefined,voice:ReturnType<typeof scheduleTone>|undefined;
  function stop(){
    ++generation;
    voice?.stop();voice=undefined;
    const old=context;context=undefined;
    if(old)void old.close().catch(()=>{});
  }
  return {async play(input:ToneSettings,onEnd:()=>void){
    if(disposed)return false;
    const settings=copyTone(input);
    stop();
    const mine=generation,instance=makeContext();context=instance;
    try{
      await instance.resume();
      if(disposed||mine!==generation)return false;
      if(instance.state!=='running')throw Error('Браузер не дозволив запустити звук.');
      const next=scheduleTone(instance,settings);voice=next;
      next.oscillator.onended=()=>{
        next.disconnect();
        if(mine===generation&&!disposed){stop();onEnd();}
      };
      return true;
    }catch(error){
      if(disposed||mine!==generation)return false;
      stop();throw error;
    }
  },stop,dispose(){disposed=true;stop();}};
}
