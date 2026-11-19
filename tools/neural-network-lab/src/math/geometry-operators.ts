export const GEOMETRY_OPERATORS=Object.freeze({Coordinate:[2,2],Point:[2,2],Midpoint:[2,2],Distance:[2,2],Polygon:[1,1000]} as const);
export const GEOMETRY_NAMES:Readonly<Record<string,keyof typeof GEOMETRY_OPERATORS>>=Object.freeze({midpoint:'Midpoint',distance:'Distance',polygon:'Polygon'});
export const isGeometryOperator=(op:unknown):op is keyof typeof GEOMETRY_OPERATORS=>typeof op==='string'&&Object.hasOwn(GEOMETRY_OPERATORS,op);
