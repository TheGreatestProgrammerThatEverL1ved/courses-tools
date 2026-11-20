import {PRESENTATION_FIELDS,presentationTemplate} from '../../plot/presentation/model.ts';
import type {PresentationField} from '../../plot/presentation/model.ts';
import {MathFailure} from '../../math/contract.ts';

/** Scope operators are recognized only outside balanced groups. */
export function topSeparator(source:string,pattern:RegExp):{index:number;length:number}|undefined{
  let depth=0;
  for(let i=0;i<source.length;i++){
    if(depth===0&&(source[i]==='\\'||i===0||!/[A-Za-z\\]/.test(source[i-1]))){
      const m=pattern.exec(source.slice(i));if(m)return {index:i,length:m[0].length};
    }
    if('({['.includes(source[i]))depth++;
    else if(')}]'.includes(source[i]))depth--;
  }
}
const withPattern=/^(?:\\(?:operatorname|mathrm)\s*\{\s*with\s*\}|with(?![A-Za-z_]))/;
export const withSeparator=(s:string)=>topSeparator(s,withPattern);
export function regressionSeparator(s:string):number{
  let depth=0;
  for(let i=0;i<s.length;i++){
    if(depth===0&&(s[i]==='~'||s[i]==='∼'||s.startsWith('\\sim',i)&&!/[A-Za-z]/.test(s[i+4]??'')))return i;
    if('({['.includes(s[i]))depth++;else if(')}]'.includes(s[i]))depth--;
  }
  return -1;
}
export const regressionBody=(s:string,i:number)=>s.slice(i+(s.startsWith('\\sim',i)?4:1));

// Deliberately conservative for invalid drafts as well as complete expressions.
export function hasAnalysisSource(s:string):boolean{
  return /[~∼'′∫∑∏]|\\(?:prime|int|sum|prod|sim)\b|\b(?:with|measurementValue|measurementError)\b|(?:^|[^A-Za-z])(?:sum|prod|int)\s*_|(?:^|[^A-Za-z])d\s*\/\s*d[A-Za-z]\b|\\(?:frac|dfrac|tfrac)\s*\{\s*d\s*\}\s*\{\s*d/.test(s)
    || (()=>{const m=/^\s*((?:[A-Za-z\u0370-\u03ff]|\\[A-Za-z]+)(?:_\{?[A-Za-z0-9\u0370-\u03ff]+\}?)?)\s*(?:\\left)?\([^=]*\)(?:\\right)?\s*=([\s\S]*)$/u.exec(s);
      if(!m)return false;
      const tidy=(text:string)=>text.replace(/[_]\{([A-Za-z0-9\u0370-\u03ff]+)\}/gu,'_$1').replace(/\\(?:left|right)\s*/g,'').replace(/\s+/g,'');
      const name=tidy(m[1]);const body=tidy(m[2]);
      if(body.includes(name+'('))return true;
      // Refuse silent downgrade even for a draft that mixes Greek aliases.
      return /(?:cases\W|\\begin\{cases\})/.test(body)&&/[\\\u0370-\u03ff]/u.test(name);
    })();
}

/** Inspect only parsed math, not ordinary label text. */
function presentationMathSources(field:PresentationField,source:string):readonly string[]{
  if(PRESENTATION_FIELDS[field]!=='template')return [source];
  try{return presentationTemplate(source).flatMap(p=>p.kind==='expression'?[p.source]:[]);}
  catch(error){if(!(error instanceof MathFailure))throw error;return [];}
}

export function rowUsesAnalysis(row:import('../dependencies.ts').CalculatorRow):boolean{
  return (!row.legacySyntax&&[row.source,row.parameterBounds?.min,row.parameterBounds?.max,
    row.sliderBounds?.min,row.sliderBounds?.max,row.sliderBounds?.step].some(s=>s!==undefined&&hasAnalysisSource(s)))
    ||(Object.entries(row.presentation??{}) as [PresentationField,string][]).some(([field,source])=>presentationMathSources(field,source).some(hasAnalysisSource));
}

export function normalizeAnalysisSource(source:string):string{
  return source.replace(/′/g,"'").replace(/∫/g,'\\int').replace(/∑/g,'\\sum').replace(/∏/g,'\\prod')
    .replace(/(^|[^A-Za-z\\])(sum|prod|int)(?=\s*_)/g,'$1\\$2')
    .replace(/(^|[({,])\s*d\s*\/\s*d([A-Za-z])(?=\s)/g,'$1\\frac{d}{d$2}')
    .replace(/\\(sum|prod)_\(([^()]*)\)/g,'\\$1_{$2}')
    .replace(/(\\int_)([+\-]?\d+)(?=\s*\^)/g,'$1{$2}')
    .replace(/(\\(?:sum|prod|int)_(?:\{[^{}]*\}|[+\-]?\d+|\w)\s*\^)([+\-]?\d+)(?![.\d])/g,'$1{$2}');
}

export function hasLongAnalysisAst(tree:unknown):boolean{
  const stack=[tree];
  while(stack.length){
    const node=stack.pop();if(!Array.isArray(node))continue;
    if(['Integral','SumOver','ProductOver','Recursive','FitModel'].includes(node[0]))return true;
    stack.push(...node.slice(1));
  }
  return false;
}
