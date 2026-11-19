const keyword=/^(?:\bfor\b|\\(?:operatorname|mathrm)\{for\})/;
/** Only a top-level keyword; declarations before it keep their normal '='. */
export function forSeparator(source:string):{index:number;length:number}|undefined{
 let depth=0;for(let i=0;i<source.length;i++){const c=source[i];if(depth===0){const m=keyword.exec(source.slice(i));if(m&&(c==='\\'||i===0||!/[A-Za-z]/.test(source[i-1])))return {index:i,length:m[0].length};}if('({['.includes(c))depth++;else if(')}]'.includes(c))depth--;}
}

export const hasGeneratorSource=(source:string)=>/\bfor\b|\\(?:operatorname|mathrm)\{for\}|\.\.\.|…|\\(?:ldots|dots)(?![A-Za-z])/.test(source);
