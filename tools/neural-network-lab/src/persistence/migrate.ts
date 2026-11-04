import { assertPortableData, record, SCHEMA_VERSION } from './schema.ts';
export interface Migration {readonly from:number;readonly to:number;readonly apply:(copy:Record<string,unknown>)=>Record<string,unknown>}
/** Pure sequential engine. No historic format is claimed until a released
 * version and its migration fixtures are registered. Tests use synthetic data. */
export function runMigrations(input:unknown,target:number,steps:readonly Migration[]):unknown{
 assertPortableData(input);if(!record(input)||!Number.isSafeInteger(input.schemaVersion))throw Error('Відсутня schemaVersion.');
 let copy=structuredClone(input),version=copy.schemaVersion as number;
 if(version>target)throw Error('Невідома майбутня версія файла.');
 while(version<target){const candidates=steps.filter(s=>s.from===version);if(candidates.length!==1||candidates[0].to!==version+1)throw Error('Немає перевіреного послідовного ланцюжка міграції.');copy=candidates[0].apply(structuredClone(copy));version++;if(copy.schemaVersion!==version)throw Error('Міграція не встановила цільову версію.');assertPortableData(copy);}
 return copy;
}
export function migrateReleased(input:unknown):unknown{
 if(!record(input)||input.schemaVersion!==SCHEMA_VERSION)throw Error('Підтримується перший випущений формат schemaVersion 1; інші версії невідомі.');
 return runMigrations(input,SCHEMA_VERSION,[]);
}
