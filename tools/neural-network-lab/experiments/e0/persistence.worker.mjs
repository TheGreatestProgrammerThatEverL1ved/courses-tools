import { validateFile } from './persistence.mjs';
postMessage({kind:'ready',noDOM:typeof document==='undefined'});
onmessage=async({data})=>{
  try{
    if(data.kind==='export'){
      const file=new File([JSON.stringify(data.candidate)],'демонстрація.nnlab.json',{type:'application/json'});
      await validateFile(file,{decodeImage});
      postMessage({requestId:data.requestId,file});return;
    }
    const result=await validateFile(data.file,{decodeImage});
    postMessage({requestId:data.requestId,...result},result.decoded.map(r=>r.buffer));
  }catch(error){postMessage({requestId:data.requestId,error:error.message});}
};
async function decodeImage(bytes,expected){
  const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
  try{if(bitmap.width!==expected.width||bitmap.height!==expected.height)throw Error('resource:decoded-size');}
  finally{bitmap.close();}
}
