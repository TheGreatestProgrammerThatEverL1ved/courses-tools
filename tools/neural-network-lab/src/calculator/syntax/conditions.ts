import {forSeparator} from './generator-keyword.ts';
import {withSeparator} from './analysis-source.ts';
import { fail } from '../../math/contract.ts';
/** Delimiters are syntax, never executable callbacks. Each leaf still uses the
 * bounded CE parser and the complete raw AST whitelist. */
function split(source:string,separator:string):string[]{
  let depth=0,start=0;const parts:string[]=[];
  for(let i=0;i<source.length;i++){
    if('({['.includes(source[i]))depth++;
    else if(')}]'.includes(source[i]))depth--;
    else if(depth===0&&source.startsWith(separator,i)){parts.push(source.slice(start,i));start=i+separator.length;i+=separator.length-1;}
  }
  parts.push(source.slice(start));return parts;
}
export function parseConditionalSource(source:string,leaf:(source:string)=>unknown,depth=0,legacy=false):unknown {
  if(depth>128)fail('depth-budget','Завелика вкладеність умов.');
  const recurse=(s:string)=>parseConditionalSource(s,leaf,depth+1,legacy);
  const s=source.trim().replace(/\\(?:left|right)/g,'').replace(/\\([{}])/g,'$1');
  const cases=/^\\begin\{cases\}([\s\S]*)\\end\{cases\}$/.exec(s);
  if(cases){
    const pairs=cases[1].split(/\\\\/).filter(row=>row.trim()).flatMap(row=>{
      const parts=split(row,'&');if(parts.length!==2)fail('syntax-error','Рядок cases потребує значення та умови.');
      return [parts[1].trim()===''?'True':recurse(parts[1]),recurse(parts[0])];
    });if(!pairs.length)fail('syntax-error','Порожній cases.');return ['Which',...pairs];
  }
  const call=/^(?:\\operatorname\{cases\}|cases)\(([\s\S]*)\)$/.exec(s);
  if(call){
    const entries=split(call[1],',');const pairs=entries.flatMap((entry,i)=>{
      const parts=split(entry,':');if(parts.length===2)return [recurse(parts[0]),recurse(parts[1])];
      if(parts.length===1&&i===entries.length-1)return ['True',recurse(entry)];
      return fail('syntax-error','cases потребує condition:value та необов’язкове останнє значення.');
    });return ['Which',...pairs];
  }
  // A trailing condition is distinguished from TeX exponent/fraction groups by
  // a comparison/boolean inside the group. Nested groups remain balanced.
  if(s.endsWith('}')){
    let nesting=0,open=-1;
    for(let i=s.length-1;i>=0;i--){if(s[i]==='}')nesting++;else if(s[i]==='{'&&--nesting===0){open=i;break;}}
    const condition=s.slice(open+1,-1);
    if(open>0&&/[<>=]|\\(?:le|ge|ne|land|lor)\b/.test(condition)&&!['^','_'].includes(s[open-1]))return ['Restrict',recurse(s.slice(0,open)),recurse(condition)];
  }
  const words=legacy?s:s.replace(/\band\b/g,'\\land ').replace(/\bor\b/g,'\\lor ').replace(/\bnot\b/g,'\\neg ');
  return leaf(words.replace(/>=/g,'\\ge ').replace(/<=/g,'\\le ').replace(/!=/g,'\\ne '));
}
/** Only a top-level assignment separator; comparisons and conditions do not
 * create declarations or leak binders from a piecewise branch. */
export function definitionEqual(source:string):number {
  if(/^\s*(?:cases\(|\\begin\{cases\})/.test(source))return -1;
   let depth=0;const limit=Math.min(forSeparator(source)?.index??source.length,withSeparator(source)?.index??source.length);
  for(let i=0;i<limit;i++){
    const c=source[i];if('({['.includes(c))depth++;else if(')}]'.includes(c))depth--;
    else if(c==='='&&depth===0&&!['<','>','!','='].includes(source[i-1])&&source[i+1]!=='=')return i;
  }
  return -1;
}
