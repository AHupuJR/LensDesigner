// The cloud queue continues after this tab is closed. No browser-driven native steps.
export function setupAutoDesigner({cloud,getDesign,nativeApi,activity,getLanguage,tr,notify}){
 const $=id=>document.getElementById(id);let running=false;
 const stages={queued:'Queued',selecting_structure:'Hunyuan is selecting a structure…',structure_selected:'Structure selected',website_analysis:'Analyzing the selected structure…',website_optimization:'Refining the structure…',native_export:'Preparing the native prescription…',native_optimization:'Zemax is optimizing and exporting plots…',website_verification:'Verifying the native result…',completed:'Completed',failed:'Failed'};
 async function invoke(action,data={}){const app=await cloud(),r=(await app.callFunction({name:'layr-agent',data:{action,...data}})).result;if(!r?.ok)throw Error(r?.message||'The cloud design service did not respond.');return r}
 function progress(job){$('auto-stage').textContent=stages[job.stage]||stages[job.status]||job.status;$('auto-progress').value=['queued','selecting_structure','structure_selected','website_analysis','website_optimization','native_export','native_optimization','website_verification','completed'].indexOf(job.stage);if(job.selection)$('auto-selection').textContent=tr(job.selection.name)+' · '+job.selection.reason}
 async function receive(job,original,resumed){
  progress(job);if(job.status!=='succeeded'||!job.result?.ok)throw Error(job.result?.message||job.error||'The cloud design workflow did not complete.');
  const result=job.result,unchanged=!resumed&&JSON.stringify(getDesign())===original;
  const applied=await nativeApi.presentAutonomous(result,unchanged);
  $('auto-stage').textContent=applied?'Cloud design completed and applied. Undo is available.':'Cloud results are ready. Review the candidate before applying.';
  $('auto-selection').textContent=tr(result.autoDesign.selection.name)+' · '+result.autoDesign.reason;
  activity('Autonomous cloud design completed: '+result.autoDesign.selection.id);notify?.(result);
  return {selected:result.autoDesign.selection,selectionReason:result.autoDesign.reason,requirements:result.autoDesign.spec,fieldSampling:result.fieldSampling,websiteStage:result.websiteStage,websiteRecheck:result.websiteRecheck,nativeBefore:result.before,nativeMetrics:result.metrics,candidateApplied:applied,filesReady:{zmx:!!result.nativeFile,layout:!!result.artifacts?.layout,spots:!!result.artifacts?.spots}};
 }
 async function monitor(job,original,resumed=false){
  const deadline=Math.min(job.expiresAt+10000,Date.now()+610000);
  while(['queued','running'].includes(job.status)&&Date.now()<deadline){progress(job);await new Promise(r=>setTimeout(r,2400));job=(await invoke('lens_zemax_get',{jobId:job.id})).job}
  return receive(job,original,resumed);
 }
 async function run(input){
  if(running)throw Error('A cloud design task is already being monitored.');
  const spec={...input,language:getLanguage()};
  const original=JSON.stringify(getDesign());running=true;$('auto-start').disabled=true;
  try{const reply=await invoke('lens_autodesign_submit',{spec});progress(reply.job);return await monitor(reply.job,original)}
  catch(e){$('auto-stage').textContent=e.message;throw e}
  finally{running=false;$('auto-start').disabled=false}
 }
 $('auto-form').onsubmit=e=>{e.preventDefault();run({eflUm:Number($('auto-efl').value)*1000,fNumber:Number($('auto-fnum').value),fullFovDeg:Number($('auto-fov').value),fieldPositions:$('auto-positions').value.split(',').map(Number),maxElements:Number($('auto-max-elements').value),surfaceProfile:$('auto-profile').value,goal:$('auto-goal').value.trim()}).catch(()=>{})};
 $('auto-resume').onclick=async()=>{if(running)return;running=true;try{const {job}=await invoke('lens_autodesign_latest');if(!job){$('auto-stage').textContent='No cloud design task was found for this browser.';return}await monitor(job,null,true)}catch(e){$('auto-stage').textContent=e.message}finally{running=false}};
 return {run};
}
