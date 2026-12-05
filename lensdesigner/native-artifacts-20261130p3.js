// Download actual result bytes, without a third-party ZIP or image service.
export function nativeBytes(text){const a=new Uint8Array(2+text.length*2);a[0]=255;a[1]=254;for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a[2+i*2]=c&255;a[3+i*2]=c>>8}return a}
const decode=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
const encoder=new TextEncoder();
const table=Array.from({length:256},(_,n)=>{for(let j=0;j<8;j++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
const crc32=bytes=>{let c=0xffffffff;for(const b of bytes)c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0};
export function zipStored(entries){
 const local=[],central=[],now=new Date(),date=((Math.max(1980,now.getFullYear())-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate(),time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);let offset=0,centralSize=0;
 for(const [filename,bytes] of entries){
  const name=encoder.encode(filename),crc=crc32(bytes),head=new Uint8Array(30),h=new DataView(head.buffer);
  h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x800,true);h.setUint16(10,time,true);h.setUint16(12,date,true);h.setUint32(14,crc,true);h.setUint32(18,bytes.length,true);h.setUint32(22,bytes.length,true);h.setUint16(26,name.length,true);
  const dir=new Uint8Array(46),d=new DataView(dir.buffer);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(12,time,true);d.setUint16(14,date,true);d.setUint32(16,crc,true);d.setUint32(20,bytes.length,true);d.setUint32(24,bytes.length,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);
  local.push(head,name,bytes);central.push(dir,name);offset+=head.length+name.length+bytes.length;centralSize+=dir.length+name.length;
 }
 const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
 return new Blob([...local,...central,end],{type:'application/zip'});
}
function download(filename,blob){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}
export function setupArtifacts(trackDownload){
 let current=null;const $=id=>document.getElementById(id);
 function clear(){current=null;$('native-artifacts').hidden=true;$('native-download-set').disabled=true;for(const id of ['native-layout-image','native-spots-image'])$(id).removeAttribute('src')}
 function show(result){
  current=result;const artifacts=result.artifacts||{};
  $('native-artifacts').hidden=false;
  for(const [kind,id] of [['layout','native-layout-image'],['spots','native-spots-image']]){
   const image=artifacts[kind],valid=image?.mime==='image/png'&&typeof image.base64==='string'&&/^iVBORw0KGgo/.test(image.base64);
   $(id).closest('article').hidden=!valid;
   if(valid){$(id).src='data:image/png;base64,'+image.base64;$(id).width=image.width;$(id).height=image.height}else $(id).removeAttribute('src');
   $('native-download-'+kind).disabled=!valid;
  }
  $('native-download-set').disabled=!(result.nativeFile&&artifacts.layout&&artifacts.spots);
  const layoutSource=$('native-layout-source');
  if(layoutSource)layoutSource.textContent=artifacts.layout?.source?.startsWith('Zemax real-ray intersections')?'Layout drawn from native ray intersections.':'Zemax native cross-section export.';
  $('native-artifact-note').textContent=(result.artifactWarnings||[]).join(' ')||(!artifacts.layout||!artifacts.spots?'Run a new native calculation to generate both optical plots.':'ZMX and plots belong to the same native calculation.');
 }
 for(const kind of ['layout','spots'])$('native-download-'+kind).onclick=()=>{const image=current?.artifacts?.[kind];if(image){download(image.filename,new Blob([decode(image.base64)],{type:'image/png'}));trackDownload(kind)}};
 $('native-download-set').onclick=()=>{
  if(!current?.nativeFile||!current.artifacts?.layout||!current.artifacts?.spots)return;
  const entries=[[current.filename,nativeBytes(current.nativeFile)],...['layout','spots'].map(kind=>[current.artifacts[kind].filename,decode(current.artifacts[kind].base64)]),['measurements.json',encoder.encode(JSON.stringify({engine:current.engine,inputName:current.inputName,operation:current.operation,method:current.method,units:current.units,metrics:current.metrics,crossEngineValidation:current.crossEngineValidation,physicalValidation:current.physicalValidation,rayValidation:current.rayValidation,websitePhysicalValidation:current.websitePhysicalValidation,rejectionReason:current.rejectionReason,rmsDefinition:current.rmsDefinition,fieldDefinition:current.fieldDefinition,rayColorBy:current.rayColorBy,autoDesign:current.autoDesign,websiteStage:current.websiteStage,websiteRecheck:current.websiteRecheck,optimizationAccepted:current.optimizationAccepted,design:current.design,plotSources:Object.fromEntries(Object.entries(current.artifacts).map(([k,v])=>[k,v.source]))},null,2))]];
  download(current.filename.replace(/\.zmx$/i,'-results.zip'),zipStored(entries));
  trackDownload('result-set');
 };
 clear();return {show,clear};
}
