export async function setupPatentLibrary({loadPreset,tr,getLanguage}){
 const root=document.getElementById('patent-cards'),filter=document.getElementById('patent-filter');
 const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 try{
  const response=await fetch('patent-references.json?v=20261130a1');if(!response.ok)throw Error('Reference index unavailable');const {references}=await response.json();
  for(const company of new Set(references.map(r=>r.company))){const option=document.createElement('option');option.value=company;option.textContent=company;filter.append(option)}
  function render(){root.innerHTML=references.filter(r=>filter.value==='all'||r.company===filter.value).map(r=>`<article class="patent-card"><div class="panel-title"><span class="badge">${escape(r.company)}</span><span class="small">${escape(r.date)}</span></div><span class="small" data-no-i18n>${escape(r.id)}</span><h3>${escape(getLanguage()==='zh'?r.titleZh:r.title)}</h3><p>${escape(getLanguage()==='zh'?r.summaryZh:r.summary)}</p><span class="reference-state">${tr('Reference only')}</span><div class="paper-actions"><a class="button" href="${escape(r.url)}" target="_blank" rel="noopener">${tr('Open patent')}</a><button data-reference-seed="${escape(r.seed)}">${tr('Related classic')}</button></div>${r.id==='US4240705A'?`<a class="small" href="canon-US4240705A-example1-reference.json" download>${tr('Download prescription reference')}</a>`:''}<p class="small">${tr('Not an engine-validated patent reconstruction.')}</p></article>`).join('');}
  root.onclick=e=>{const b=e.target.closest('[data-reference-seed]');if(b){loadPreset(b.dataset.referenceSeed);document.getElementById('workspace').scrollIntoView({behavior:'smooth'})}};
  filter.onchange=render;document.addEventListener('lensdesigner-language-changed',render);render();
 }catch{root.textContent=getLanguage()==='zh'?'专利资料暂未加载，请刷新重试。':'Patent references could not load. Please refresh.'}
}
