import {COLOR_NAMES} from '../../math/color-operators.ts';
import {COLLECTION_NAMES} from '../../math/collections-operators.ts';
import { GEOMETRY_NAMES } from '../../math/geometry.ts';
import { SCALAR_NAMES } from '../../math/catalog/scalar.ts';
import { checkTime, fail, GREEK_NAMES } from '../../math/contract.ts';
import type { Limits } from '../../math/contract.ts';
import { GREEK_GLYPHS } from '../../math/symbols.ts';
import { isActivationName } from '../../math/activations.ts';
import {normalizeAnalysisSource} from './analysis-source.ts';
import {lowerStatisticalMembers,normalizeStatisticalCalls} from './statistical-source.ts';
import {statisticalSourceNames} from '../../math/analysis/statistical-operators.ts';

const commands = new Set([
  ...statisticalSourceNames,
  ...Object.keys(COLOR_NAMES),...Object.keys(COLLECTION_NAMES),...Object.keys(GEOMETRY_NAMES),...Object.keys(SCALAR_NAMES).filter(n=>/^[a-z]+$/.test(n)),
  'for','ldots','dots','le','leq','ge','geq','ne','neq','land','lor','neg','begin','end',
  'frac', 'dfrac', 'tfrac', 'sqrt', 'left', 'right', 'cdot', 'times', 'mathbin',
  'pi', 'exponentialE', 'imaginaryI', 'infty', 'mathrm', 'operatorname', 'prime','int','sum','prod','sim', ...GREEK_NAMES,
]);

/** Lexical gate before the CE parser: no macros, styles, HTML or silent TeX stripping.
 * The source remains untouched; only CE's unsupported mathbin wrapper is removed
 * from the derived parser input. This is not the clipboard or row classifier.
 */
export function prepareRealSource(source: string, limits: Limits, deadline: number,legacy=false,preStatistics=false): string {
  if (typeof source !== 'string') fail('invalid-input', 'Source має бути LaTeX-рядком.');
  if (source.length > limits.maxSourceLength) fail('source-budget', 'Вираз перевищує ліміт довжини.');
  if (!source.trim()) fail('syntax-error', 'Порожній вираз.');
  if(!legacy){
    source=normalizeAnalysisSource(source);
    if(!preStatistics)source=lowerStatisticalMembers(source);
    source=source.replace(/∞/g,'\\infty').replace(/≤/g,'\\le ').replace(/≥/g,'\\ge ');
  }
  if(/\\(?:begin|end)\s*\{(?!cases\})/.test(source))fail('unsupported-command','Підтримується лише середовище cases.');
  let index = 0;
  let tokens = 0;
  let prefixes = 0;
  const groups: string[] = [];
  while (index < source.length) {
    checkTime(deadline);
    const char = source[index];
    if (/\s/.test(char)) { index++; continue; }
    if (/^(?:NaN|Infinity)(?![A-Za-z])/.test(source.slice(index))) {
      fail('nonfinite-number', 'NaN та Infinity не підтримуються.');
    }
    if (++tokens > limits.maxSyntaxTokens) fail('syntax-budget', 'Перевищено кількість токенів.');
    if(!legacy&&(source.startsWith('...',index)||char==='…')){index+=char==='…'?1:3;prefixes=0;continue;}
    if (char === '\\') {
      const command = /^\\([A-Za-z]+|[{}\\,;! ])/.exec(source.slice(index));
      if (!command) fail('syntax-error', 'Некоректна LaTeX-команда.');
      const name = command[1];
      if ((!commands.has(name)||(legacy||preStatistics)&&statisticalSourceNames.includes(name)) && !/^[{}\\,;! ]$/.test(name)) {
        fail('unsupported-command', 'Ця LaTeX-команда не підтримується E2.3.', { operator: name });
      }
      index += command[0].length;
      prefixes = ['sqrt', 'frac', 'dfrac', 'tfrac'].includes(name) ? prefixes + 1 : 0;
    } else if (/[\d.]/.test(char)) {
      const literal = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(index))?.[0];
      if (!literal) fail('syntax-error', 'Некоректне число.');
      index += literal.length;
      if ((source[index] === '.'&&(legacy||!source.startsWith('...',index))) || /[eE]/.test(source[index] ?? '')) {
        fail('syntax-error', 'Незавершене число.');
      }
      if (/^0x/i.test(source.slice(index - literal.length))) fail('syntax-error', 'Шістнадцяткові числа не підтримуються.');
      if (!Number.isFinite(Number(literal))) fail('nonfinite-number', 'Число не є скінченним.');
      prefixes = 0;
    } else if ('({['.includes(char)) {
      groups.push(char);
      if (groups.length > limits.maxDepth) fail('depth-budget', 'Перевищено глибину групування.');
      index++; prefixes = 0;
    } else if (')}]'.includes(char)) {
      const open = groups.pop();
      if (!open || '({['.indexOf(open) !== ')}]'.indexOf(char)) fail('syntax-error', 'Незбалансовані дужки.');
      index++; prefixes = 0;
    } else if (/[A-Za-z\u0370-\u03ff+\-−*/^_,=<>|!:&]/u.test(char)||!legacy&&"'~∼".includes(char)) {
      prefixes = '+-−'.includes(char) ? prefixes + 1 : 0;
      index++;
    } else fail('syntax-error', 'Непідтримуваний символ у LaTeX.');
    if (prefixes > limits.maxDepth) fail('depth-budget', 'Перевищено глибину вкладених операторів.');
  }
  if (groups.length) fail('syntax-error', 'Незакриті дужки.');
  const input=legacy?source:source.replace(/\\(?:operatorname|mathrm)\{tau\}|\\tau(?![A-Za-z_])|τ(?![A-Za-z_0-9])/gu,'(2\\pi)');
  return (legacy||preStatistics?input:normalizeStatisticalCalls(input)).replace(/\\operatorname\{\s*\\mathrm\{\s*nPr\s*\}\s*\}/g,'\\operatorname{nnlabPermutation}').replace(/\\(?:operatorname|mathrm)\{\s*nPr\s*\}/g,'\\operatorname{nnlabPermutation}').replace(/\\mathbin\{\\(cdot|times)\}/g, (_match, operator: string) => `\\${operator} `)
    // Reserved bare names are tokens too, never a product of letters. Keep
    // explicit operator styles and simple subscripts intact; source is retained.
    .replace(/\\(?:operatorname|mathrm)\s*\{\s*(?:\\mathrm\s*\{\s*)?[A-Za-z]+\s*\}\s*\}?|_\s*\{[A-Za-z0-9\u0370-\u03ff]+\}|_[A-Za-z0-9\u0370-\u03ff]|\\[A-Za-z]+|[A-Za-z]+/gu,
       token => token==='nPr'&&!legacy?'\\operatorname{nnlabPermutation}':!legacy&&(token==='width'||token==='height') ? `\\operatorname{${token}}` : token==='theta'&&!legacy ? '\\theta' : token==='tau'&&!legacy ? '(2\\pi)' : token==='pi'&&!legacy ? '\\pi' : isActivationName(token) || !legacy&&(Object.hasOwn(SCALAR_NAMES,token)||Object.hasOwn(GEOMETRY_NAMES,token)||Object.hasOwn(COLOR_NAMES,token)||Object.hasOwn(COLLECTION_NAMES,token)||['for','with','measurementValue','measurementError','conj','conjugate','Re','Im','arg'].includes(token)) ? `\\operatorname{${token}}` : token)
    // Keep the Greek identifier variant; pinned CE otherwise reads GoldenRatio.
    .replace(/\\varphi(?![A-Za-z])/g, 'φ')
    // Unicode letters in simple subscripts otherwise become quoted CE strings.
    .replace(/_\{([A-Za-z0-9\u0370-\u03ff]+)\}/gu, (_match, index: string) =>
      `_{${[...index].map(char => GREEK_GLYPHS[char] ?? char).join('')}}`)
    .replace(/_([\u0370-\u03ff])/gu, (_match, char: string) => `_{${GREEK_GLYPHS[char] ?? char}}`);
}
