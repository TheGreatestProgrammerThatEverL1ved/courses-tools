import type { LabDocument } from '../state/document.ts';
import {hasAnalysisSource} from '../calculator/syntax/analysis-source.ts';
import {hasStatisticalSource} from '../calculator/syntax/statistical-source.ts';
import {presentationExpressions} from '../plot/presentation/model.ts';
/** Explicit export marker distinguishes new files from released v1 files;
 * old authored scalar products keep their legacy lexical profile on import. */
export function requiresExtendedMath(d:LabDocument):boolean {return d.items.some(i=>i.kind==='math'||i.kind==='table');}

const complexSource=(s:string)=>/(?<![A-Za-z_\\])(?:conj|conjugate|Re|Im|arg)\s*(?:\\left\s*)?\(/.test(s)
  || /\\(?:operatorname|mathrm)\s*\{\s*(?:\\mathrm\s*\{\s*)?(?:conj|conjugate|Re|Im|arg)\s*\}/.test(s);
export function mathCapabilities(d:LabDocument) {
  let analysis=false,complex=d.complexMode===true,statistics=false,randomSamples=false;
  const inspect=(s?:string|null)=>{
    if(!s)return;
    analysis ||= hasAnalysisSource(s);complex ||= complexSource(s);statistics ||= hasStatisticalSource(s);
  };
  for(const item of d.items){
    if(item.kind==='math'){
      randomSamples ||= item.randomSamples!==undefined;
      if(!item.legacySyntax){
        inspect(item.source);inspect(item.parameterBounds?.min);inspect(item.parameterBounds?.max);
        inspect(item.sliderBounds?.min);inspect(item.sliderBounds?.max);inspect(item.sliderBounds?.step);
      }
      for(const source of presentationExpressions(item.presentation))inspect(source);
    }else if(item.kind==='table'){
      randomSamples ||= item.randomSamples!==undefined;
      for(const c of item.columns){
        inspect(c.formula);for(const cell of c.cells)inspect(cell.source);
        for(const source of presentationExpressions(c.presentation))inspect(source);
      }
    }
  }
  return {analysis,complex,statistics,randomSamples};
}
