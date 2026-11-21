import {isStatisticalAnalysis,methodName,statisticalSourceNames} from '../../math/analysis/statistical-operators.ts';
import {fail} from '../../math/contract.ts';

const names=statisticalSourceNames.join('|'),opening=String.raw`(?=\s*(?:\\left\s*)?\()`;
const call=new RegExp(String.raw`(?<![A-Za-z_\\])\\?(${names})${opening}|(?<![A-Za-z_\\])\\(?:operatorname|mathrm)\s*\{\s*(?:\\mathrm\s*\{\s*(?:nnlabStat)?(${names})\s*\}\s*|(?:nnlabStat)?(${names})\s*)\}${opening}`,'g');
const nameOf=(a?:string,b?:string,c?:string)=>a??b??c!;
const dotted=/\.\s*(?:\\(?:mathrm|operatorname)\s*\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}|([A-Za-z][A-Za-z0-9]*))/g;
const callNames=(s:string)=>[...s.matchAll(call)].map(m=>nameOf(m[1],m[2],m[3]));
const methods=(s:string)=>[...s.matchAll(dotted)].map(m=>methodName(m[1]??m[2]));
export const hasStatisticalSource=(s:string)=>callNames(s).length>0||s.includes('nnlabStat')||methods(s).some(Boolean);
export const hasStatisticalAnalysisSource=(s:string)=>callNames(s).some(isStatisticalAnalysis)||methods(s).some(isStatisticalAnalysis);
export const hasRandomSource=(s:string)=>[...callNames(s),...methods(s)].some(n=>n==='random'||n==='samplerandom');
export const normalizeStatisticalCalls=(s:string)=>s.replace(call,(_token,a,b,c)=>`\\operatorname{nnlabStat${nameOf(a,b,c)}}`);

// Lower only published postfix names; a decimal point or an unknown command
// is never consumed. The engine still parses every operand and owns precedence.
export function lowerStatisticalMembers(source:string):string{
  const skipBack=(end:number)=>{while(end&&/\s/.test(source[end-1]))end--;return end;};
  const symbolStart=(end:number)=> {
    const m=/(?:\\(?:operatorname|mathrm)\s*\{\s*(?:\\mathrm\s*\{\s*)?[A-Za-z]+\s*\}\s*\}?|(?:\\[A-Za-z]+|[A-Za-z\u0370-\u03ff])(?:_\{[A-Za-z0-9\u0370-\u03ff]+\}|_[A-Za-z0-9\u0370-\u03ff])?|[A-Za-z][A-Za-z0-9]*)$/u.exec(source.slice(0,end));
    return m?.index??end;
  };
  const receiver=(end:number)=>{
    end=skipBack(end);
    if(source[end-1]!==')'&&source[end-1]!==']')return symbolStart(end);
    const close=source[end-1],open=close===')'?'(':'[';let depth=0;
    for(let i=end-1;i>=0;i--){
      if(source[i]===close)depth++;
      if(source[i]!==open||--depth!==0)continue;
      const fenced=/\\left\s*$/.exec(source.slice(0,i)),start=fenced?.index??i;
      if(close===']')return start;
      return symbolStart(skipBack(start));
    }
    return end;
  };
  for(let count=0;;count++){
    const match=[...source.matchAll(dotted)].find(m=>methodName(m[1]??m[2]));
    if(!match)return source;
    if(count>=128||source.length>40_000)fail('syntax-budget','Перевищено бюджет статистичних звернень до полів.');
    const op=methodName(match[1]??match[2])!,start=receiver(match.index),end=match.index+match[0].length;
    if(start===match.index||!source.slice(start,match.index).trim())fail('syntax-error','Перед крапкою потрібне статистичне значення.');
    const args=/^\s*(?:\\left\s*)?\(/.exec(source.slice(end));
    let next=end,tail='';
    if(args&&['pdf','pmf','cdf','inversecdf','samplerandom','testnull','testconf'].includes(op)){
      const body=end+args[0].length;let depth=1;
      for(next=body;next<source.length;next++){if(source[next]==='(')depth++;if(source[next]===')'&&!--depth)break;}
      if(depth)fail('syntax-error','Незакриті аргументи статистичного методу.');
      const content=source.slice(body,next).replace(/\\right\s*$/,'').trim();
      tail=content?','+content:'';next++;
    }
    source=source.slice(0,start)+`\\operatorname{${op}}(${source.slice(start,match.index).trim()}${tail})`+source.slice(next);
  }
}
