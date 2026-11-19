import {bindingSource} from '../../network/bindings.ts';
import type {MathItem} from '../../state/items.ts';
import type {EvaluatedRow,CalculatorDiagnostic} from '../../calculator/dependencies.ts';
import type {CurveStyle,PointStyle} from '../styles.ts';
import type {CurveLabel} from '../curve-label.ts';
import type {PointLabel} from '../point-label.ts';
import {colorHex} from '../../math/colors.ts';
import {PRESENTATION_FIELDS} from './model.ts';
import type {PresentationField,PresentationValue} from './model.ts';
export interface ResolvedPresentation {
 readonly visible:boolean;readonly curveVisible:boolean;readonly pointVisible:boolean;
 readonly style:CurveStyle;readonly pointStyle:PointStyle;readonly curveLabel:CurveLabel;readonly pointLabel:PointLabel;
 readonly errors:readonly {readonly field:PresentationField;readonly diagnostic:CalculatorDiagnostic}[];
}
/** Accepted typed data only. Numeric expressions are never evaluated in UI.
 * Dense style lists follow list order; sparse columns follow physical rows. */
export function presentationResolver(item:MathItem,row?:EvaluatedRow){
 const sources=item.presentation,valid=!!row&&row.id===item.id&&row.source===(item.binding?bindingSource(item.binding):item.source)&&JSON.stringify(row.presentation)===JSON.stringify(sources);
 const fields=Object.keys(sources??{}) as PresentationField[],results=valid?row.presentationResult:undefined;
 const hasLists=fields.some(field=>{const result=results?.[field];return result?.ok&&typeof result.value==='object'&&(result.value.kind==='list'||result.value.kind==='labels');});
 function resolve(index=0,position=index):ResolvedPresentation{
  const style={...item.curveStyle},pointStyle={...item.pointStyle},curveLabel={...item.curveLabel},pointLabel={...item.pointLabel};
  const errors:{field:PresentationField;diagnostic:CalculatorDiagnostic}[]=[];let visible=item.visible,curveVisible=true,pointVisible=true,missingCurveLabel=false,missingPointLabel=false;
  const absent=(field:PresentationField)=>{
   if(field==='curveLabel'||field==='curveLabelVisible')missingCurveLabel=true;
   else if(field==='pointLabel'||field==='pointLabelVisible')missingPointLabel=true;
   else if(field.startsWith('curve'))curveVisible=false;
   else if(field.startsWith('point'))pointVisible=false;
   else visible=false;
  };
  for(const field of fields){
   const result=results?.[field];
   if(!result?.ok){absent(field);if(result&&!result.ok)errors.push({field,diagnostic:result.diagnostic});continue;}
   let value:PresentationValue|undefined=result.value;
   if(typeof value==='object'&&(value.kind==='list'||value.kind==='labels')){
    const slot=value.slots?value.slots.positions.indexOf(position):index;
    value=slot<0?undefined:value.values[slot] as PresentationValue|undefined;
   }
   if(value===undefined){absent(field);continue;}
   if(PRESENTATION_FIELDS[field]==='color'){
    if(typeof value!=='object'||value.kind!=='color'){absent(field);continue;}
    if(field==='curveColor')style.color=colorHex(value);else pointStyle.color=colorHex(value);continue;
   }
   switch(field){
    case 'curveLabel':curveLabel.text=value as string;break;
    case 'pointLabel':pointLabel.text=value as string;break;
    case 'curveWidth':style.width=value as number;break;
    case 'curveOpacity':style.opacity=value as number;break;
    case 'curveLine':style.line=(['solid','dashed','dotted'] as const)[value as number];break;
    case 'pointSize':pointStyle.size=value as number;break;
    case 'pointOpacity':pointStyle.opacity=value as number;break;
    case 'pointFilled':pointStyle.marker=value?'filled':'open';break;
    case 'visible':visible=item.visible&&!!value;break;
    case 'curveLabelVisible':curveLabel.visible=!!value;break;
    case 'pointLabelVisible':pointLabel.visible=!!value;break;
   }
  }
  if(missingCurveLabel)curveLabel.visible=false;if(missingPointLabel)pointLabel.visible=false;
  return {visible,curveVisible,pointVisible,style,pointStyle,curveLabel,pointLabel,errors};
 }
 return {resolve,hasLists};
}
