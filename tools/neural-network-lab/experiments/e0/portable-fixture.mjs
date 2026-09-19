import { digest } from './persistence.mjs';
export async function fixture(pngBytes) {
  // Фіксовані реалізовані значення випадкового списку, не Math.random() при імпорті.
  const resource={id:'r1',mediaType:'image/png',encoding:'base64',byteLength:pngBytes.length,sha256:await digest(pngBytes),data:''};
  for(let i=0;i<pngBytes.length;i+=32768)resource.data+=String.fromCharCode(...pngBytes.subarray(i,i+32768));resource.data=btoa(resource.data);
  return {format:'courses-tools/neural-network-lab',schemaVersion:1,mathSemanticsVersion:1,
    requiredCapabilities:['expressions.v1','network.v1','bindings.v1','images.png.v1','interaction.v1'],
    metadata:{documentId:'e0-demo',title:'Дві сигмоїди',createdAt:'2026-09-19',producerVersion:'e0-experiment'},
    document:{items:[
      {id:'folder',kind:'folder',title:'Приклад'},
      {id:'f',kind:'expression',source:'f(x)=1/(1+exp(-(5*x-5)))-1/(1+exp(-(5*x-15)))',folderId:'folder',style:{color:'#9333b8',dash:0},visible:true},
      {id:'linked-y',kind:'linked-expression',visible:true},
      {id:'img',kind:'image',resourceId:'r1',x:0,y:0,scale:1,rotation:0,opacity:.8},
      {id:'note',kind:'note',text:'<script>Це звичайний текст</script>'},
      {id:'table',kind:'table',columns:[{id:'cx',values:[0,2,4]},{id:'cy',source:'f(cx)'}]}],
    itemOrder:['folder','f','linked-y','img','note','table'],symbols:[{id:'f-symbol',displayName:'f',definitionItemId:'f'}],
    sliders:[{symbolId:'k',value:.25,min:0,max:1,step:.01,animation:{mode:'loop',playing:true}}],
    network:{id:'network',layers:[{id:'l0',kind:'input',neuronIds:['x']},{id:'l1',kind:'hidden',neuronIds:['h1','h2'],activation:'sigmoid'},{id:'l2',kind:'output',neuronIds:['y'],activation:'identity'}],
      neurons:[{id:'x',layerId:'l0'},{id:'h1',layerId:'l1',biasParameterId:'b1'},{id:'h2',layerId:'l1',biasParameterId:'b2'},{id:'y',layerId:'l2',biasParameterId:'by'}],
      edges:[{id:'e1',fromNeuronId:'x',toNeuronId:'h1',weightParameterId:'w1'},{id:'e2',fromNeuronId:'x',toNeuronId:'h2',weightParameterId:'w2'},{id:'e3',fromNeuronId:'h1',toNeuronId:'y',weightParameterId:'w3'},{id:'e4',fromNeuronId:'h2',toNeuronId:'y',weightParameterId:'w4'}],
      parameters:[['w1',5],['w2',5],['w3',1],['w4',-1],['b1',-5],['b2',-15],['by',0]].map(([id,value])=>({id,value,controlRange:[-20,20]})),
      currentInputs:[{inputId:'x',value:2}],initializer:{seed:123,weightDistribution:'uniform',biasDistribution:'uniform'}},
    bindings:[{id:'binding',itemId:'linked-y',networkId:'network',targetId:'y',quantity:'y',status:'ok'}],
    plot:{viewport:[-4,11,6,-4],axes:'linear',grid:'cartesian',angleMode:'radians',complexMode:false,slice:{inputId:'x',fixedInputs:[]},visibleOutputs:['y']},
    interaction:{actions:[{id:'a1',source:'k→k+.1'}],ticker:{playing:true,intervalMs:1000},animationSettings:{playing:true},toneSettings:{playing:true,frequency:440,gain:.05},currentValues:{k:.25}},
    stochasticValues:[{nodeId:'sample',realizedValue:[.123,.987,.456],generatorState:123}],selection:{entityKind:'parameter',entityId:'w1'},workspace:{panelRatios:[.25,.25,.25,.25],collapsedPanels:[]}},resources:[resource]};
}
