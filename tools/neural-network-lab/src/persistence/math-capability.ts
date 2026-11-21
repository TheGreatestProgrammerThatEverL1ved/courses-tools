import type { LabDocument } from '../state/document.ts';
import {hasAnalysisSource} from '../calculator/syntax/analysis-source.ts';
import {hasStatisticalSource} from '../calculator/syntax/statistical-source.ts';
import {presentationExpressions} from '../plot/presentation/model.ts';
import type {CalculatorItem,MathItem} from '../state/items.ts';
/** Explicit export marker distinguishes new files from released v1 files;
 * old authored scalar products keep their legacy lexical profile on import. */
export function requiresExtendedMath(d:LabDocument):boolean {return d.items.some(i=>i.kind==='math'||i.kind==='table');}

const complexSource=(s:string)=>/(?<![A-Za-z_\\])(?:conj|conjugate|Re|Im|arg)\s*(?:\\left\s*)?\(/.test(s)
  || /\\(?:operatorname|mathrm)\s*\{\s*(?:\\mathrm\s*\{\s*)?(?:conj|conjugate|Re|Im|arg)\s*\}/.test(s);
export function mathCapabilities(d:LabDocument) {
  let analysis=false,complex=d.complexMode===true,statistics=false,randomSamples=false,preStatistics=false;
  const inspect=(s:string|null|undefined,prior?:true)=>{
    if(!s)return;
    analysis ||= hasAnalysisSource(s);complex ||= complexSource(s);statistics ||= !prior&&hasStatisticalSource(s);
  };
  for(const item of d.items){
    if(item.kind==='math'){
      randomSamples ||= item.randomSamples!==undefined;
      preStatistics ||= item.preStatistics===true;
      if(!item.legacySyntax){
        for(const source of mathSources(item))inspect(source,item.preStatistics);
      }
      for(const source of presentationExpressions(item.presentation))inspect(source,item.preStatistics);
    }else if(item.kind==='table'){
      randomSamples ||= item.randomSamples!==undefined;
      for(const c of item.columns){
        preStatistics ||= c.preStatistics===true||c.cells.some(cell=>cell.preStatistics===true);
        inspect(c.formula,c.preStatistics);for(const cell of c.cells)inspect(cell.source,cell.preStatistics);
        for(const source of presentationExpressions(c.presentation))inspect(source,c.preStatistics);
      }
    }
  }
  return {analysis,complex,statistics,randomSamples,preStatistics};
}
const mathSources=(i:MathItem)=>[i.source,i.parameterBounds?.min,i.parameterBounds?.max,i.sliderBounds?.min,i.sliderBounds?.max,i.sliderBounds?.step];
const possible=(sources:readonly (string|null|undefined)[])=>sources.some(s=>!!s&&hasStatisticalSource(s));
/** v1 authored syntax is not reinterpreted as statistics. Carry the narrower
 * reader profile only on rows that contain a newly reserved token. */
export function preservePreStatistics(items:readonly CalculatorItem[]):readonly CalculatorItem[]{
  return items.map(item=>{
    if(item.kind==='math'){
      const sources=[...(!item.legacySyntax?mathSources(item):[]),...presentationExpressions(item.presentation)];
      return possible(sources)?{...item,preStatistics:true as const}:item;
    }
    if(item.kind!=='table')return item;
    return {...item,columns:item.columns.map(c=>({...c,
      ...(possible([c.formula,...presentationExpressions(c.presentation)])?{preStatistics:true as const}:{}),
      cells:c.cells.map(cell=>possible([cell.source])?{...cell,preStatistics:true as const}:cell),
    }))};
  });
}
