import assert from 'node:assert/strict';
import {test} from 'node:test';
import {zoomDiagram} from '../../src/ui/network/diagram-camera.ts';

test('diagram: zoom around the cursor keeps its world point, including translated views',()=>{
 const start={x:10,y:20,scale:2};
 assert.deepEqual(zoomDiagram(start,{x:100,y:80},.5),{x:55,y:50,scale:1});
 assert.deepEqual(zoomDiagram(start,{x:100,y:80},2),{x:-80,y:-40,scale:4});
});
test('diagram: scale clamps preserve the anchor; invalid wheel arithmetic is inert',()=>{
 const start={x:10,y:-20,scale:1};
 assert.deepEqual(zoomDiagram(start,{x:20,y:40},100),{x:-140,y:-920,scale:16});
 for(const factor of [NaN,Infinity,0,-1])assert.equal(zoomDiagram(start,{x:20,y:40},factor),start);
 assert.equal(zoomDiagram(start,{x:NaN,y:40},2),start);
 assert.equal(zoomDiagram(start,{x:1e308,y:40},16),start);
 const min=zoomDiagram(start,{x:20,y:40},1e-10);
 assert.equal(min.scale,1/256);assert.equal((20-min.x)/min.scale,10);assert.equal((40-min.y)/min.scale,60);
});
