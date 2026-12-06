import {showNativePhysics} from './physical-ui-20261130p3.js';
import {fieldColor,fieldLabel} from './field-utils-20261130p3.js';
import {setupArtifacts} from './native-artifacts-20261130p3.js?v=20261205c1';
import {tr} from './i18n-20261201c3.js';
export function setupZemax({cloud,trackDownload,getDesign,getWebStage,optimizeWebsite,applyNative,validate,commit,activity}) {
 const $=id=>document.getElementById(id);
 let running=false,latest=null,submitted=null;
 const artifactUI=setupArtifacts(trackDownload);document.addEventListener('lensdesigner-language-changed',()=>showNativePhysics(latest,tr));
 const number=(x,p=2)=>Number.isFinite(x)?x.toLocaleString('en-US',{maximumFractionDigits:p}):'—';
 async function invoke(action,data={}) {
  const c=await cloud();
  const response=(await c.callFunction({name:'layr-agent',data:{action,...data}})).result;
  if(!response?.ok)throw Error(response?.message||'The native service did not respond.');
  return response;
 }
 async function refresh() {
  try {
   const info=await invoke('lens_zemax_status');
   $('zemax-connection').textContent=info.ready?'Connected · instance 21':'Waiting for cloud Zemax';
   $('zemax-connection').classList.toggle('connected',info.ready);
   if(!running)$('zemax-message').textContent=info.ready?
    'The copilot can refine the structure here, then continue with native precision refinement in this workspace.':
    'The native engine is not connected. The regular optical analysis remains available.';
   return info;
  } catch(e) {$('zemax-connection').textContent='Connection unavailable';if(!running)$('zemax-message').textContent=e.message;return null;}
 }
 function show(result) {
  latest=result;artifactUI.show(result);showNativePhysics(result,tr);
  $('zemax-results').hidden=false;
  for(const [id,key] of [['zemax-efl','efl'],['zemax-rms','rms'],['zemax-track','track']])$(id).textContent=key==='efl'?number(result.metrics[key]/1000)+' mm':number(result.metrics[key])+' µm';
  $('zemax-method').textContent=result.method+' · '+(result.inputName||'Submitted prescription');
  const comparison=result.operation==='optimize'?
   `RMS ${number(result.before.rms)} → ${number(result.metrics.rms)} µm. `+
   (result.optimizationAccepted?'Candidate passed the RMS and focal-length checks. Review it before applying.':'The candidate did not pass the acceptance checks; your workspace is unchanged.'):
   'Native polychromatic spot analysis completed. The chart shows the measured RMS radius at each field.';
  $('zemax-message').textContent=comparison;
  drawNativeChart(result);
  $('zemax-apply').disabled=result.operation!=='optimize'||!result.optimizationAccepted;
  $('zemax-download').disabled=!result.nativeFile;
  $('zemax-warning').textContent=(result.warnings||[]).join(' ');
 }
 function drawNativeChart(result) {
  const canvas=$('zemax-rms-chart'),width=canvas.clientWidth||600,height=180,dpr=devicePixelRatio||1;
  canvas.width=width*dpr;canvas.height=height*dpr;const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);
  ctx.clearRect(0,0,width,height);ctx.font='12px system-ui';ctx.fillStyle='#6d706d';ctx.fillText(tr('RMS spot radius · µm'),16,18);
  const values=result.metrics.rmsPerField,max=Math.max(1,...values);
  values.forEach((v,i)=>{
   const y=42+i*(125/values.length),barWidth=Math.max(1,v/max*(width-155));
   ctx.fillStyle='#686b67';ctx.fillText('H='+number(Math.max(...result.metrics.fields)>0?result.metrics.fields[i]/Math.max(...result.metrics.fields):0,2),16,y+13);
   ctx.fillStyle=fieldColor(result.design,result.metrics.fields[i]);ctx.beginPath();ctx.roundRect(58,y,barWidth,17,5);ctx.fill();
   ctx.fillStyle='#303830';ctx.fillText(number(v),Math.min(width-64,66+barWidth),y+13);
  });
 }
 async function run(operation='analyze') {
  if(running)throw Error('A native calculation is already running in this tab.');
  artifactUI.clear();running=true;$('zemax-analyze').disabled=true;$('zemax-optimize').disabled=true;$('zemax-apply').disabled=true;
  try {
   let websiteStage=null;
   if(operation==='optimize') {
    websiteStage=getWebStage();
    if(!websiteStage) {
     $('zemax-message').textContent='Step 1 of 2 · refining the optical structure in the website engine…';
     $('zemax-web-stage').textContent='Structure refinement is running…';
     await optimizeWebsite();websiteStage=getWebStage();
    }
    if(!websiteStage)throw Error('Complete website structure refinement before native precision refinement.');
    $('zemax-web-stage').textContent=`RMS ${number(websiteStage.before?.rms)} → ${number(websiteStage.after?.rms)} µm`;
    $('zemax-native-stage').textContent='Receiving the current refined prescription…';
   }
   const design=getDesign();validate(design);submitted=JSON.stringify(design);
   $('zemax-message').textContent='Submitting this prescription to cloud Zemax…';
   const response=await invoke('lens_zemax_submit',{operation,design});
   const deadline=Date.now()+245000;let job=response.job;
   while(['queued','running'].includes(job.status)&&Date.now()<deadline) {
    $('zemax-message').textContent=job.status==='queued'?'Queued for the native engine…':'Zemax is calculating. Your current workspace is unchanged.';
    await new Promise(resolve=>setTimeout(resolve,1800));
    job=(await invoke('lens_zemax_get',{jobId:job.id})).job;
   }
   if(job.status!=='succeeded'||!job.result?.ok)throw Error(job.result?.message||job.error||'The native calculation did not complete.');
   job.result.inputName=design.name;
   show(job.result);activity('Zemax '+operation+' completed · RMS '+number(job.result.metrics.rms)+' µm');
   $('zemax-native-stage').textContent=`RMS ${number(job.result.before.rms)} → ${number(job.result.metrics.rms)} µm`;
   let applied=false,websiteRecheck=null;
   if(operation==='optimize'&&job.result.optimizationAccepted&&JSON.stringify(getDesign())===submitted) {
    $('zemax-message').textContent='Step 2 complete · updating the workspace with the accepted native result…';
    websiteRecheck=await applyNative(job.result.design);applied=true;$('zemax-apply').disabled=true;
    $('zemax-message').textContent='Both stages completed; the accepted native prescription is in your workspace. '+(websiteRecheck?`Website verification: RMS ${number(websiteStage.before?.rms)} → ${number(websiteRecheck.rms)} µm. `:'')+'Undo is available.';
   }
   return {engine:job.result.engine,operation,method:job.result.method,websiteStage,websiteRecheck,eflTargetUm:design.targetEfl,before:job.result.before,metrics:job.result.metrics,optimizationAccepted:job.result.optimizationAccepted,candidateApplied:applied,comparisonRule:'Compare RMS within each engine only; native RSCE sampling differs from the website engine. A native candidate may trade up to 3% RMS for improved focal-length agreement.'};
  } catch(e) {$('zemax-message').textContent=e.message;activity('Zemax calculation failed: '+e.message);throw e;}
  finally{running=false;$('zemax-analyze').disabled=false;$('zemax-optimize').disabled=false;}
 }
 $('zemax-refresh').onclick=refresh;
 $('zemax-analyze').onclick=()=>run('analyze').catch(()=>{});
 $('zemax-optimize').onclick=()=>run('optimize').catch(()=>{});
 $('zemax-apply').onclick=async()=>{
  if(!latest?.optimizationAccepted)return;
  if(JSON.stringify(getDesign())!==submitted){$('zemax-message').textContent='The workspace has changed since this calculation. Run Zemax again before applying a candidate.';return;}
  validate(latest.design);running=true;try{await applyNative(latest.design);$('zemax-apply').disabled=true;$('zemax-message').textContent='Native candidate applied. Undo is available in the workspace.';}catch(e){$('zemax-message').textContent=e.message;}finally{running=false;}
 };
 $('zemax-download').onclick=()=>{
  if(!latest?.nativeFile)return;
  const bytes=new Uint8Array(2+latest.nativeFile.length*2);bytes[0]=255;bytes[1]=254;
  for(let i=0;i<latest.nativeFile.length;i++){const code=latest.nativeFile.charCodeAt(i);bytes[2+i*2]=code&255;bytes[3+i*2]=code>>8;}
  const blob=new Blob([bytes],{type:'application/octet-stream'}),url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=latest.filename;a.click();trackDownload('zemax');setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 document.addEventListener('lensdesigner-design-changed',()=>{
  if(running)return;
  artifactUI.clear();showNativePhysics(null,tr);latest=null;submitted=null;$('zemax-results').hidden=true;$('zemax-apply').disabled=true;
  $('zemax-web-stage').textContent='Website optical engine';$('zemax-native-stage').textContent='Not run for the current structure';
  $('zemax-message').textContent='The prescription changed. Run the integrated workflow to calculate this structure.';
 });
 document.addEventListener('lensdesigner-language-changed',()=>{if(latest)drawNativeChart(latest)});
 refresh();
 async function presentAutonomous(result,apply){
  if(running)throw Error('A native calculation is already running in this tab.');
  running=true;let applied=false;
  try{show(result);submitted=JSON.stringify(getDesign());$('zemax-web-stage').textContent=`RMS ${number(result.websiteStage.before.rms)} → ${number(result.websiteStage.after.rms)} µm`;$('zemax-native-stage').textContent=`RMS ${number(result.before.rms)} → ${number(result.metrics.rms)} µm`;
   if(apply&&result.optimizationAccepted){await applyNative(result.design);applied=true;$('zemax-apply').disabled=true;}
   $('zemax-message').textContent=applied?'Cloud design completed and applied. Undo is available.':'Cloud results are ready. Review the candidate before applying.';
   return applied;
  }finally{running=false}
 }
 return {run,refresh,presentAutonomous};
}
