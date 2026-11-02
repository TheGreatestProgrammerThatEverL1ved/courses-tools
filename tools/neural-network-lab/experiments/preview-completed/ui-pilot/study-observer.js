// Diagnostic observer only. Stores scalar replies, never full payload geometry.
(() => {
  const light=new URLSearchParams(location.search).has('lightObserver');
  const Native=window.Worker;
  const state=window.__g2Study={active:false,workers:0,terminated:0,jobs:[],replies:[],handlerMs:0,accountMs:0,
    reset(){this.active=true;this.jobs=[];this.replies=[];this.handlerMs=this.accountMs=0;this.stringifyCalls=this.geometryStringifyCalls=this.stringifyMs=0;this.started=performance.now();}};
  if(light) {
    const stringify=JSON.stringify;
    JSON.stringify=function(value,...args) {
      const start=state.active?performance.now():0;
      try {return stringify.call(this,value,...args);} finally {if(state.active){
        state.stringifyCalls++;state.stringifyMs+=performance.now()-start;
        if(value&&(value.geometry||value.segments||value.curves||Array.isArray(value)&&Array.isArray(value[0])&&Array.isArray(value[0][0])))state.geometryStringifyCalls++;
      }}
    };
  }
  window.Worker=class extends Native {
    constructor(...args) {
      super(...args);state.workers++;
      super.addEventListener('message',event=>{
        if(!state.active||event.data.type!=='result')return;
        const start=performance.now(),d=event.data,g=d.geometry,c=g?.curves[0]?.result;
        state.replies.push({at:start,requestId:d.requestId,sessionId:d.sessionId,
          viewport:g?.viewport,versions:Object.fromEntries(['documentEpoch','mathRevision','inputRevision','viewportRevision'].map(k=>[k,d[k]])),
          source:g?.curves[0]?.source,status:c?.ok?c.value.status:'error',stats:c?.ok?c.value.stats:undefined,
          gaps:c?.ok?c.value.gaps.map(g=>g.reason):[],payloadBytes:light?null:JSON.stringify(d).length*2,
          geometryBytes:light?null:g?JSON.stringify(g).length*2:0,vertices:c?.ok?c.value.stats?.vertices:0});
        state.accountMs+=performance.now()-start;
      });
    }
    postMessage(message,...rest) {
      if(state.active) {
        if(message.type==='evaluate')state.jobs.push({at:performance.now(),requestId:message.requestId,sessionId:message.sessionId,viewport:message.snapshot.plot.viewport});
        if(message.type==='cancel')state.cancels=(state.cancels??0)+1;
      }
      return super.postMessage(message,...rest);
    }
    addEventListener(type,listener,options) {
      if(type!=='message')return super.addEventListener(type,listener,options);
      this.bindings??=new Map();const wrapped=event=>{const start=performance.now();
        try{return typeof listener==='function'?listener.call(this,event):listener.handleEvent(event);}
        finally{if(state.active)state.handlerMs+=performance.now()-start;}};
      this.bindings.set(listener,wrapped);return super.addEventListener(type,wrapped,options);
    }
    removeEventListener(type,listener,options){super.removeEventListener(type,this.bindings?.get(listener)??listener,options);this.bindings?.delete(listener);}
    terminate(){if(state.active)state.terminated++;return super.terminate();}
  };
})();
