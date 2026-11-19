export const CONDITION_OPERATORS=Object.freeze({Less:[2,1000],LessEqual:[2,1000],Greater:[2,1000],GreaterEqual:[2,1000],Equal:[2,1000],NotEqual:[2,2],And:[2,1000],Or:[2,1000],Not:[1,1]} as const);
export const isConditionOperator=(op:unknown):op is keyof typeof CONDITION_OPERATORS=>typeof op==='string'&&Object.hasOwn(CONDITION_OPERATORS,op);
export const isBooleanAst=(ast:unknown):boolean=>ast==='True'||ast==='False'||Array.isArray(ast)&&isConditionOperator(ast[0]);
