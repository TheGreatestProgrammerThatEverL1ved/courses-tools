import {normalizeSymbol} from './symbols.ts';
import {isActivationName} from './activations.ts';
import {fail,REAL_CONSTANTS} from './contract.ts';
export function generatorBinder(raw:unknown):string{
 const name=typeof raw==='string'?normalizeSymbol(raw):undefined;
  if(!name||name==='width'||name==='height'||name==='ImaginaryUnit'||Object.hasOwn(REAL_CONSTANTS,name)||isActivationName(raw))fail('invalid-symbol','Локальна змінна генератора має бути дозволеним символом без перевизначення констант.');
 return name;
}
