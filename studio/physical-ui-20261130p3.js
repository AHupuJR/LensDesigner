export function renderPhysics(result,tr){
 const root=document.getElementById('physical-state');if(!root)return;
 const p=result?.physicalValidation;
 root.classList.toggle('passed',!!p?.passed);
 root.textContent=p?.passed?tr('Physical checks passed')+' · '+tr('Minimum transmission')+' '+(p.minTransmission*100).toFixed(1)+'% · '+tr('Maximum incidence')+' '+p.maxIncidenceDeg.toFixed(1)+'°':tr('Run analysis to verify physical constraints.');
}
export function showNativePhysics(result,tr){
 const node=document.getElementById('native-physical-state');if(!node)return;
 node.textContent=result?.physicalValidation?.passed&&result?.rayValidation?.passed?tr('Native physical checks passed')+' · '+tr('Minimum transmission')+' '+(result.rayValidation.minTransmission*100).toFixed(1)+'%':'';
}
export async function setupPhysicalAudit({tr}){
 const node=document.getElementById('audit-overview');if(!node)return;let data;
 function draw(){
  node.replaceChildren();const table=document.createElement('table');table.className='audit-table';
  const head=document.createElement('tr');for(const text of ['Structure','Cloud analysis','Web optimization','Native checks','Native result']){const th=document.createElement('th');th.textContent=tr(text);head.append(th)}table.append(head);
  for(const row of data.cases){const line=document.createElement('tr');for(const text of [tr(row.name),tr(row.cloudPassed?'Passed':'Failed'),tr(row.webOptimizationPassed?'Passed':'Failed'),tr(row.nativePassed?'Passed':'Not verified'),tr(row.nativeAccepted?'Candidate accepted':'Original retained')]){const td=document.createElement('td');td.textContent=text;line.append(td)}table.append(line)}node.append(table);
 }
 try{data=await (await fetch('physical-audit.json?v=20261130p3')).json();draw();document.addEventListener('lensdesigner-language-changed',draw)}catch{node.textContent=tr('Verification record is unavailable.');}
}
