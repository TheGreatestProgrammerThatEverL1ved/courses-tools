import { copyTone, hasToneBinding, toneSignal } from './model.ts';
import type { ToneParameters } from './model.ts';

export function scheduleTone(context:BaseAudioContext,input:ToneParameters,at=context.currentTime,liveGain=false){
  const tone=copyTone(input);
  if(hasToneBinding(tone))throw Error('Джерела тону мають бути обчислені перед відтворенням.');
  const oscillator=context.createOscillator(),gain=context.createGain();
  const end=at+tone.duration,edge=Math.min(0.005,tone.duration/4);
  let {frequency,volume}=tone,level:GainNode|undefined;
  let disconnected=false;
  function disconnect(){
    if(disconnected)return;
    disconnected=true;oscillator.onended=null;oscillator.disconnect();gain.disconnect();level?.disconnect();
  }
  try{
    oscillator.type=tone.waveform;
    oscillator.frequency.setValueAtTime(frequency,at);
    // A separate live level preserves the scheduled attack, release and end,
    // even when the bound volume changes during either edge.
    const peak=liveGain?1:volume;
    gain.gain.setValueAtTime(0,at);
    gain.gain.linearRampToValueAtTime(peak,at+edge);
    gain.gain.setValueAtTime(peak,end-edge);
    gain.gain.linearRampToValueAtTime(0,end);
    oscillator.connect(gain);
    if(liveGain){
      level=context.createGain();level.gain.setValueAtTime(volume,at);
      gain.connect(level);level.connect(context.destination);
    }else gain.connect(context.destination);
    oscillator.start(at);oscillator.stop(end);
  }catch(error){disconnect();throw error;}
  return {oscillator,disconnect,update(nextFrequency:number,nextVolume:number){
    const now=context.currentTime;
    if(disconnected||now>=end)return;
    const next=toneSignal(nextFrequency,nextVolume),time=Math.max(at,now);
    if(next.frequency!==frequency)oscillator.frequency.setValueAtTime(frequency=next.frequency,time);
    if(level&&next.volume!==volume)level.gain.setValueAtTime(volume=next.volume,time);
  },stop(){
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
  return {async play(input:ToneParameters,onEnd:()=>void,live?:{read:()=>ToneParameters;gain:boolean}){
    if(disposed)return false;
    const settings=copyTone(input);
    stop();
    const mine=generation,instance=makeContext();context=instance;
    try{
      await instance.resume();
      if(disposed||mine!==generation)return false;
      if(instance.state!=='running')throw Error('Браузер не дозволив запустити звук.');
      const current=live?live.read():settings;
      const next=scheduleTone(instance,current,instance.currentTime,live?.gain);voice=next;
      next.oscillator.onended=()=>{
        next.disconnect();
        if(mine===generation&&!disposed){stop();onEnd();}
      };
      return true;
    }catch(error){
      if(disposed||mine!==generation)return false;
      stop();throw error;
    }
  },update(frequency:number,volume:number){voice?.update(frequency,volume);},
  stop,dispose(){disposed=true;stop();}};
}
