// Private verified subtrees may be reused because every descendant is immutable
// plain data. A shallow freeze, accessor, sparse array or foreign prototype is
// never sufficient evidence. The cache itself retains no historical objects.
const verified=new WeakSet<object>();
export function deeplyFrozenData(value:unknown,visiting=new Set<object>()):boolean{
 if(value===null||value===undefined||typeof value==='string'||typeof value==='boolean')return true;
 if(typeof value==='number')return Number.isFinite(value);
 if(typeof value!=='object')return false;
 if(verified.has(value))return true;
 if(visiting.has(value)||!Object.isFrozen(value))return false;
 const array=Array.isArray(value),prototype=Object.getPrototypeOf(value),keys=Reflect.ownKeys(value);
 if(prototype!==(array?Array.prototype:Object.prototype)&&!(prototype===null&&!array)||array&&keys.length!==value.length+1)return false;
 visiting.add(value);
 for(const key of keys){if(array&&key==='length')continue;if(typeof key!=='string'||array&&!/^(0|[1-9]\d*)$/.test(key)){visiting.delete(value);return false;}
  const descriptor=Object.getOwnPropertyDescriptor(value,key)!;
  if(!('value' in descriptor)||!descriptor.enumerable||!deeplyFrozenData(descriptor.value,visiting)){visiting.delete(value);return false;}
 }
 visiting.delete(value);verified.add(value);return true;
}
