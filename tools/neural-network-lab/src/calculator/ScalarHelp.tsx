import { SCALAR_NAMES, SCALAR_FUNCTIONS } from '../math/catalog/registry.ts';
const names=Object.entries(SCALAR_NAMES).filter(([,op],i,entries)=>entries.findIndex(([,o])=>o===op)===i).map(([name,op])=>({name,arity:op==='Sqrt'?1:op==='Root'?2:SCALAR_FUNCTIONS[op][0]}));
export function ScalarHelp(){return <details className="calculator-help scalar-help"><summary>Математичні функції</summary>
 <p>Наберіть назву з аргументами: log(8,2), sin(x), root(-8,3). Одиниці кутів перемикаються в налаштуваннях площини. Гіперболічні функції від них не залежать.</p>
 <p>{names.map(({name,arity})=><code key={name}>{name}({arity===2?'a,b':'x'}) </code>)}</p>
 <p>Константи: pi, tau, e. width і height — поточні розміри площини у CSS-пікселях, лише для читання.</p>
 <p>Область: y=x^2&#123;x&gt;0&#125;; діапазон: y=x^2&#123;y&lt;4&#125;. Частини: cases(x&gt;0:sqrt(x),0). Умови поєднуються через and/or; неактивна гілка не обчислюється.</p>
 <p>Точки: A=(0,0), B=(2,4), midpoint(A,B), distance(A,B). Полігон: polygon((0,0),(3,0),(0,2)); вершини можуть залежати від спільних змінних. Вироджений полігон не має заливки.</p>
 <p>Списки: L=[1,2,3], L[2], L[3,1], L^2; y=L*x будує сімейство, (L,L^2) — набір точок. join, sort, unique, repeat(values,counts) працюють зі списками. Для shuffle(L) натисніть «Перемішати списки»; отриманий порядок зберігається у файлі. «Вигляд точки» → «З’єднати точки набору» додає лінію в порядку списку.</p>
 <p>round округлює половини від нуля. arccot має гілку (0,π), у градусах (0,180). Полюси й некоректні аргументи мають локальну діагностику; ділянки без числового обґрунтування не з’єднуються.</p>
 </details>;}
