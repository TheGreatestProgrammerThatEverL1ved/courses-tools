import { fileURLToPath } from 'node:url';
const adapter=fileURLToPath(new URL('./adapter.ts',import.meta.url));
const entry=fileURLToPath(new URL('./main.ts',import.meta.url));
const registry=fileURLToPath(new URL('./registry.ts',import.meta.url));
function once(source,old,next,label) {
  if(source.split(old).length!==2)throw Error('G1-R pilot source drift: '+label);
  return source.replace(old,next);
}
export function pilotPlugin(metadata, sourceOverrides={}) {
  return {name:'test-only-g1r-ui-pilot',enforce:'pre',
    load(id) {return sourceOverrides[id];},
    transformIndexHtml:{order:'pre',handler(html) {
      if(!html.includes('id="recorder-bar"'))throw Error('pilot needs physical recorder fixture');
      html=html.replace('Neural Network Lab — комплексний тест','Neural Network Lab — G1-R UI pilot')
        .replace('Порожній графік автоматично підготує точку.','Перед записом оберіть «Крива x−12». У тому самому сеансі порівняйте B та G1-R; порядок дій вільний.')
        .replace('E2.9i-comprehensive','G1-R-UI-comparison');
      return {html,tags:[{tag:'meta',attrs:{name:'pilot-build',content:JSON.stringify(metadata)},injectTo:'head'},
        {tag:'script',attrs:{type:'module',src:entry},injectTo:'body'}]};
    }},
    transform(code,id) {
      if(id.endsWith('/src/plot/adapter.ts')) {
        code=`import { measured } from ${JSON.stringify(registry)};\n`+code;
        code=once(code,"      if (disposed) return;", "      return measured('numeric-render',()=>{\n      if (disposed) return;",'render begin');
        code=once(code,'    },\n    dispose()', '      });\n    },\n    dispose()','render end');
        return {code,map:null};
      }
      if(id.endsWith('/src/plot/session.ts')) {
        code=`import { measured } from ${JSON.stringify(registry)};\nimport { createPilotPolicy, pilotGestures, pilotStore } from ${JSON.stringify(adapter)};\n`+code;
        code=once(code,'  function refresh() {',"  function refresh() {return measured('refresh',refreshBody);}\n  function refreshBody() {",'symmetric refresh observation');
        code=once(code,'const viewportGestures = createViewportGesture(store, viewportLock, curveFit.cancel);',
          'const finishOutcome = {current:undefined};\n  const viewportGestures = pilotGestures(createViewportGesture(pilotStore(store, kind=>{finishOutcome.current=kind;}), viewportLock, curveFit.cancel), () => pilot, finishOutcome);','coordinator');
        code=once(code,'  function revoke(fenceAcceptance = true) {',
          '  const pilot = createPilotPolicy({store,scheduler,target,show,accept,retry:()=>api.retry(),readDisplay:()=>lastDisplay,isLocked:()=>viewportLock.getSnapshot()});\n  function revoke(fenceAcceptance = true) {\n    pilot.fence("production-revoke");','fences');
        code=once(code,"    if ('kind' in value) {", "    pilot.accepted(publication,current,value);\n    if ('kind' in value) {",'accepted observation');
        code=once(code,'      const preview = previewBase ? projectPreview(previewBase.geometry, current.viewport) : undefined;',
          '      if (pilot.input(current,acceptanceGeneration)) return;\n      const preview = previewBase ? projectPreview(previewBase.geometry, current.viewport) : undefined;','gesture policy');
        code=once(code,'  return {\n    viewportLock,','  const api = {\n    viewportLock,','retry binding');
        code=once(code,'disposed = true; revoke(); viewportGestures.dispose();','disposed = true; revoke(); pilot.dispose(); viewportGestures.dispose();','dispose');
        if(!code.endsWith('  };\n}\n'))throw Error('pilot session return drift');
        code=code.slice(0,-2)+'  return api;\n}\n';
        return {code,map:null};
      }
      if(id.endsWith('/physical-fixture/main.ts')) {
        code=once(code,"    build: document.querySelector('meta[name=\"physical-build\"]')?.getAttribute('content'),",
          "    build: document.querySelector('meta[name=\"physical-build\"]')?.getAttribute('content'),\n    pilotBuild: window.__g1Pilot.build(), initialMode: window.__g1Pilot.mode, pilotObservation: {visualIntervalMs:100, rendererIsPaint:false, symmetricStoreFrames:true},",'recorder build');
        code=once(code,'return { at: performance.now(), viewport:', 'return { pilot: window.__g1Pilot?.snapshot(), mode: window.__g1Pilot?.mode, at: performance.now(), viewport:', 'recorder state');
        code=once(code,'    curves: s.curves.slice(0, 12)', '    curveCount:s.curves.length,curvesTruncated:s.curves.length>12,curves: s.curves.slice(0, 12)', 'renderer curve truncation');
        code=once(code,'      samples: c.x.slice(0, 8)', '      range:[c.x[0],c.x.at(-1)],last:[c.x.at(-1),c.y.at(-1)],verticesTruncated:c.x.length>8,samples: c.x.slice(0, 8)', 'renderer geometry range');
        code=once(code,'  const unsubscribe = window.__plot.store.subscribe(addState);',`  let pilotLive=true,lastVisual=-Infinity,pendingFinal=false,lastRenderer=-Infinity,rendererPending=false;
  const observeRenderer=(reason,force=false)=>{
    if(!pilotLive||rendererPending||!force&&performance.now()-lastRenderer<100)return;
    rendererPending=true;requestAnimationFrame(()=>{
      rendererPending=false;if(!pilotLive)return;lastRenderer=performance.now();
      if(!current.events.add({type:'pilot-renderer',event:reason,at:performance.now(),mode:window.__g1Pilot.mode,state:state(),geometry:geometry()}))stop('capacity-limit; incomplete');
    });
  };
  const unpilot=window.__g1Pilot.subscribe(row=>{
    const lifecycle=['mode-change','gesture-begin','gesture-finish','policy-fence','finishing'];
    if(row.event==='gesture-finish')pendingFinal=true;
    if(!lifecycle.includes(row.event)) {
      if(!['derived','accepted'].includes(row.event))return;
      if(!(row.event==='accepted'&&pendingFinal)&&row.at-lastVisual<100)return;
      lastVisual=row.at;if(row.event==='accepted')pendingFinal=false;
    }
    if(!current.events.add({type:'pilot',...row})){stop('capacity-limit; incomplete');return;}
    if(['derived','finishing','accepted','mode-change'].includes(row.event))observeRenderer(row.event,lifecycle.includes(row.event));
  });
  const unsubscribe = window.__plot.store.subscribe(()=>{addState();observeRenderer('store');});`,'recorder events');
        code=once(code,'    unlisten(); unsubscribe(); finalize();','    pilotLive=false;unpilot();unlisten(); unsubscribe(); finalize();','recorder detach');
        return {code,map:null};
      }
    },
  };
}
