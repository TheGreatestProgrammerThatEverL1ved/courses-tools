export const COLOR_OPERATORS=Object.freeze({Rgb:[3,3],Hsv:[3,3],Okhsv:[3,3],Oklab:[3,3],Oklch:[3,3]} as const);
export type ColorOperator=keyof typeof COLOR_OPERATORS;
export const COLOR_NAMES:Readonly<Record<string,ColorOperator>>=Object.freeze({rgb:'Rgb',hsv:'Hsv',okhsv:'Okhsv',oklab:'Oklab',oklch:'Oklch'});
export const isColorOperator=(op:unknown):op is ColorOperator=>typeof op==='string'&&Object.hasOwn(COLOR_OPERATORS,op);
