import {checkTime,fail} from '../../math/contract.ts';
import type {Limits} from '../../math/contract.ts';
import {normalizeSymbol} from '../../math/symbols.ts';
import {parseConditionalSource} from './conditions.ts';
import {forSeparator} from './generator-keyword.ts';
import {withSeparator} from './analysis-source.ts';
const ellipsis=/^(?:\.\.\.|…|\\(?:ldots|dots)(?![A-Za-z]))/;
function parts(source:string,separator:string):string[]{let depth=0,start=0;const out:string[]=[];for(let i=0;i<source.length;i++){if('({['.includes(source[i]))depth++;else if(')}]'.includes(source[i]))depth--;else if(depth===0&&source.startsWith(separator,i)){out.push(source.slice(start,i));start=i+separator.length;i+=separator.length-1;}}out.push(source.slice(start));return out;}
/** Masks only complete collection constructs, never arithmetic identities.
 * Fresh placeholders cannot collide with an authored identifier. */
export function parseGeneratorSource(source:string,leaf:(source:string,locals:ReadonlySet<string>)=>unknown,limits:Limits,deadline:number,legacy=false):unknown{
 let sequence=0,work=0;const replacements=new Map<string,unknown>();
 const check=()=>{checkTime(deadline);if(++work>4*(limits.maxSourceLength*limits.maxDepth+limits.maxNodes))fail('operation-budget','Перевищено бюджет розбору генератора.');};
 const mask=(node:unknown)=>{check();let name:string;do{name='nnlabScoped'+sequence++;}while(source.includes(name));replacements.set(name,node);return `\\operatorname{${name}}`;};
 const replace=(node:unknown):unknown=>{check();if(typeof node==='string'&&replacements.has(node))return replacements.get(node);if(Array.isArray(node))return [node[0],...node.slice(1).map(replace)];return node;};
 function parse(text:string,locals:ReadonlySet<string>,depth:number):unknown{
  check();if(depth>limits.maxDepth)fail('depth-budget','Завелика вкладеність генераторів.');
   const s=text.trim().replace(/\\(?:left|right)/g,'');
   const withBinding=legacy?undefined:withSeparator(s);
   if(withBinding){
    const rhs=parts(s.slice(withBinding.index+withBinding.length),'=');
    if(rhs.length!==2)fail('syntax-error','with потребує локальне визначення a=E; для вкладення використайте дужки.');
    const raw=replace(leaf(rhs[0].trim(),locals)),name=typeof raw==='string'?normalizeSymbol(raw):undefined;
    if(!name||locals.has(name))fail('invalid-symbol','with не може захопити активну локальну змінну.',{reason:'with-capture'});
    return ['ScopedWith',name,parse(s.slice(0,withBinding.index),new Set([...locals,name]),depth+1),parse(rhs[1],locals,depth+1)];
   }
  const separator=legacy?undefined:forSeparator(s);
  if(separator){
   const body=s.slice(0,separator.index),clauses=parts(s.slice(separator.index+separator.length),',');
   if(!body.trim()||!clauses.length||clauses.length>32)fail('syntax-error','for потребує body та до 32 локальних змінних.');
   const scope=new Set(locals),names=new Set<string>(),bindings:unknown[]=[];
   for(const clause of clauses){
    const normalized=clause.replace(/<=/g,'\\le ').replace(/>=/g,'\\ge '),comparisons:{index:number;length:number;operator:string}[]=[];let nesting=0;
    for(let i=0;i<normalized.length;i++){const c=normalized[i];if('({['.includes(c))nesting++;else if(')}]'.includes(c))nesting--;else if(nesting===0){const match=/^(?:<|>|\\(?:leq?|geq?)(?![A-Za-z]))/.exec(normalized.slice(i));if(match){comparisons.push({index:i,length:match[0].length,operator:match[0]});i+=match[0].length-1;}}}
    let raw:unknown,input:unknown;
    if(comparisons.length){
     if(comparisons.length!==2)fail('syntax-error','Неперервний for потребує двох меж.');
     const [first,second]=comparisons,left=normalized.slice(0,first.index),middle=normalized.slice(first.index+first.length,second.index),right=normalized.slice(second.index+second.length),increasing=first.operator.startsWith('<')||first.operator.startsWith('\\le');
     if(increasing!==(second.operator.startsWith('<')||second.operator.startsWith('\\le')))fail('syntax-error','Межі інтервалу мають однаковий напрямок порівняння.');
     raw=replace(leaf(middle.trim(),scope));
     const endpoint=(part:string):unknown=>{const token=part.trim();if(/^[+−-]?\\infty$/.test(token))return ['Unbounded',/^[-−]/.test(token)?-1:1];return parse(part,scope,depth+1);};
     const closed=(op:string)=>op.startsWith('\\')?'True':'False';
     input=['Interval',endpoint(increasing?left:right),endpoint(increasing?right:left),closed(increasing?first.operator:second.operator),closed(increasing?second.operator:first.operator)];
    }else{
     const fields=parts(clause,'=');if(fields.length!==2)fail('syntax-error','Локальне визначення for має вигляд a=список або min≤a≤max.');
     raw=replace(leaf(fields[0].trim(),scope));input=parse(fields[1],scope,depth+1);
    }
    const name=typeof raw==='string'?normalizeSymbol(raw):undefined;
    if(!name||names.has(name))fail('invalid-symbol','Локальні змінні одного for мають бути різними символами.');
    // Bounds/inputs see outer and earlier binders, never this new binder.
    bindings.push(['Bind',name,input]);names.add(name);scope.add(name);
   }
   return ['For',parse(body,scope,depth+1),...bindings];
  }
  const range=legacy?undefined:rangeParts(s);
  if(range)return ['Range',...range.map(part=>parse(part,locals,depth+1))];
   return parseConditionalSource(s,part=>!legacy&&(forSeparator(part)||withSeparator(part)||rangeParts(part))?parse(part,locals,depth+1):replace(leaf(rewriteGroups(part,locals,depth),locals)),depth,legacy);
 }
 function rangeParts(s:string):string[]|undefined{
  if(s[0]!=='['||s.at(-1)!==']')return;
  let depth=0;
  for(let i=1;i<s.length-1;i++){
   check();const c=s[i];if('({['.includes(c))depth++;else if(')}]'.includes(c))depth--;
   else if(depth===0){const match=ellipsis.exec(s.slice(i));if(match){
    const left=s.slice(1,i).replace(/,\s*$/,''),right=s.slice(i+match[0].length,-1).replace(/^\s*,/,'');const prefix=parts(left,',');
    if(prefix.length<1||prefix.length>2||prefix.some(p=>!p.trim())||!right.trim()||parts(right,',').length!==1)fail('syntax-error','Діапазон має вигляд [start...end] або [start,next...end].');
    return [...prefix,right];
   }}
  }
 }
 function rewriteGroups(s:string,locals:ReadonlySet<string>,depth:number):string{
  if(depth>limits.maxDepth)fail('depth-budget','Завелика вкладеність генератора.');
  let out='';for(let i=0;i<s.length;i++){
   check();const c=s[i];if(!'({['.includes(c)){out+=c;continue;}
   const open=i,stack=[c];let end=i;
   while(stack.length&&++end<s.length){check();const next=s[end];if('({['.includes(next))stack.push(next);else if(')}]'.includes(next))stack.pop();}
   if(stack.length)fail('syntax-error','Незакрита група генератора.');
   const group=s.slice(open,end+1),inside=s.slice(open+1,end),command=/\\(?:operatorname|mathrm|begin|end)$/.test(s.slice(0,open));
   if(command)out+=group;
   else if(!legacy&&rangeParts(group)){const placeholder=mask(parse(group,locals,depth+1));out+=/[A-Za-z0-9_\])}]$/.test(out.trim())?'['+placeholder+']':placeholder;}
    else if(!legacy&&withSeparator(inside)&&parts(inside,',').length>1)
      out+=c+parts(inside,',').map(part=>withSeparator(part)?mask(parse(part,locals,depth+1)):rewriteGroups(part,locals,depth+1)).join(',')+s[end];
    else if(!legacy&&(forSeparator(inside)||withSeparator(inside)||c==='('&&parts(inside,',').length===1&&(/}\s*$/.test(inside)&&/[<>=]|\\(?:leq?|geq?|ne|land|lor)(?![A-Za-z])/.test(inside)||/^(?:cases\(|\\begin\{cases\})/.test(inside.trim()))))out+=c+mask(parse(inside,locals,depth+1))+s[end];
   else out+=c+rewriteGroups(inside,locals,depth+1)+s[end];
   i=end;
  }return out;
 }
 return parse(source,new Set(),0);
}
