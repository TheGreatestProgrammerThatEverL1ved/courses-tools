import {GREEK_GLYPHS} from '../../math/symbols.ts';
import type {CalculatorRow} from '../dependencies.ts';
import type {CalculatorItem,MathItem} from '../../state/items.ts';
import {bindingSource} from '../../network/bindings.ts';
import {defaultPointLabel} from '../../plot/point-label.ts';
import {defaultCurveLabel} from '../../plot/curve-label.ts';
import type {TableItem} from './model.ts';

export function tableSymbol(symbol:string):string{const [name,index]=symbol.split('_'),head=Object.entries(GREEK_GLYPHS).find(([,canonical])=>canonical===name)?.[0]??name;return index?`${head}_{${index}}`:head;}

/** The only table compiler: the ordinary resolver/Worker owns every formula. */
export function calculatorRows(items:readonly CalculatorItem[]):readonly CalculatorRow[]{
 const sourceText=items.flatMap(i=>i.kind==='math'?[i.source,...Object.values(i.presentation??{})]:i.kind==='table'?i.columns.flatMap(c=>[c.symbol,c.formula??'',...Object.values(c.presentation??{}),...c.cells.map(cell=>cell.source)]):[]).join('\n').replace(/\s/g,''),used=new Set<string>();let next=0;
  const fresh=()=>{let symbol:string;do{symbol='table'+next++;}while(sourceText.includes(symbol)||used.has(symbol));used.add(symbol);return 'q_{'+symbol+'}';};
  const rows:CalculatorRow[]=[],orders=new Map(items.flatMap(item=>item.kind==='table'?item.shuffleOrders??[]:[]).map(entry=>[entry.rowId,entry.orders]));
  const samples=new Map(items.flatMap(item=>item.kind==='table'?item.randomSamples??[]:[]).map(entry=>[entry.rowId,entry.samples]));
 for(const item of items){
  if(item.kind==='math'){
    const {id,source,binding,legacySyntax,preStatistics,parameterBounds,sliderBounds,shuffleOrders,randomSamples,connectPoints,featureBinding,presentation}=item;
    if(binding||source.trim())rows.push({id,source:binding?bindingSource(binding):source,...(legacySyntax?{legacySyntax}:{}),...(preStatistics?{preStatistics}:{}),...(parameterBounds?{parameterBounds}:{}),...(sliderBounds?{sliderBounds}:{}),...(shuffleOrders?{shuffleOrders}:{}),...(randomSamples?{randomSamples}:{}),...(connectPoints?{connectPoints}:{}),...(featureBinding?{featureBinding}:{}),...(presentation?{presentation}:{})});
  }else if(item.kind==='table'){
   for(const column of item.columns){
     if(column.formula===null)for(let i=0;i<item.rowIds.length;i++){const cell=column.cells[i];rows.push({id:cell.id,source:fresh()+'='+cell.source,...(cell.preStatistics?{preStatistics:true as const}:{}),tableCell:{tableId:item.id,columnId:column.id,rowId:item.rowIds[i]}});}
     rows.push({id:column.id,source:tableSymbol(column.symbol)+'='+(column.formula??'[]'),...(column.preStatistics?{preStatistics:true as const}:{}),tableColumn:{tableId:item.id,rowIds:item.rowIds,...(column.formula===null?{cellIds:column.cells.map(c=>c.id)}:{})}});
   }
    for(const column of item.columns.slice(1))rows.push({id:column.plotId,source:`(${tableSymbol(item.columns[0].symbol)},${tableSymbol(column.symbol)})`,...(column.preStatistics?{preStatistics:true as const}:{}),...(column.presentation?{presentation:column.presentation}:{}),...(column.connectPoints?{connectPoints:true}:{})});
  }
 }
 return rows.map(row=>{
  const shuffleOrders=orders.get(row.id),randomSamples=samples.get(row.id);
  return shuffleOrders||randomSamples?{...row,...(shuffleOrders?{shuffleOrders}:{}),...(randomSamples?{randomSamples}:{})}:row;
 }).sort((a,b)=>a.id.localeCompare(b.id));
}
/** Presentation-only math-shaped series, never persisted as extra items. */
export function tablePlots(table:TableItem):readonly MathItem[]{return table.columns.slice(1).map(c=>({kind:'math',id:c.plotId,parentId:table.parentId,source:`(${tableSymbol(table.columns[0].symbol)},${tableSymbol(c.symbol)})`,...(c.presentation?{presentation:c.presentation}:{}),visible:c.visible,curveStyle:c.curveStyle,pointStyle:c.pointStyle,curveLabel:defaultCurveLabel,pointLabel:defaultPointLabel}));}
export function plotItems(items:readonly CalculatorItem[]):readonly MathItem[]{return items.flatMap(i=>i.kind==='math'?[i]:i.kind==='table'?tablePlots(i):[]);}
