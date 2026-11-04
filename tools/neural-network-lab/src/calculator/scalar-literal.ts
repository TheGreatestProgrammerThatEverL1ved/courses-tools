/** Lexical numeric editing only, never a mathematical expression evaluator.
 * Source remains authoritative; CE/dependency evaluation runs in the Worker. */
export function scalarLiteral(source:string):{head:string;value:number}|undefined {
  const split=source.indexOf('=');if(split<0)return;
  const head=source.slice(0,split).trim();if(!/^(?:[a-zA-Zα-ωΑ-Ω]|\\[A-Za-z]+)(?:_(?:\{[\p{L}\d]+\}|[\p{L}\d]))?$/u.test(head)||['x','y','pi','\\pi'].includes(head))return;
  const body=source.slice(split+1).replace(/\s/g,'');
  const simple=/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  let value:number;
  if(simple.test(body))value=Number(body);
  else {
    const scientific=/^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\\(?:cdot|times)10\^\{([+-]?\d+)\}$/.exec(body);
    if(!scientific)return;value=Number(scientific[1]+'e'+scientific[2]);
  }
  if(!Number.isFinite(value))return;return {head,value};
}
export function numericLiteral(text:string):number|undefined {
  const source=text.trim();
  if(!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(source))return;
  const value=Number(source);return Number.isFinite(value)?value:undefined;
}
export function scalarSource(head:string,value:number):string {
  if(!Number.isFinite(value))throw Error('Потрібне скінченне значення.');
  const [mantissa,exponent]=String(value).split('e');return head+'='+(exponent?mantissa+'\\cdot 10^{'+exponent+'}':mantissa);
}
