const $ = id => document.getElementById(id);
const finite = Number.isFinite;
const f = (n, decimals = 2) => finite(n) ? n.toFixed(decimals) : '—';
const palette = ['#dc5068', '#3672d8', '#179776', '#8868bc', '#c07d31'];

export function setupOptiAgent({getDesign, getRevision, getLanguage, request, callEngine, apply, activity, presets, load, nameOf, downloadZmx}) {
  const ui = $('optiagent-tools');
  const zh = () => getLanguage() === 'zh';
  const L = (en,cn) => zh() ? cn : en;
  const options = $('oa-surfaces');
  const trials = $('oa-trials');
  const summary = $('oa-result');
  const status = $('oa-status');
  const run = $('oa-run');
  const accept = $('oa-apply');
  const exportButton = $('oa-export');
  const startingPoints = $('oa-starting-points');
  let mode = 'synthesize', working = false, candidate = null, selection = new Set(), state = null;
  const flags = [...ui.querySelectorAll('[data-oa-mode]')];
  const messages = {
    synthesis:['Synthesize a lens','生成镜头'],
    completion:['Complete prescription','补全处方'],
    focus:['Through-focus RMS','离焦 RMS'],
    start:['Run','运行'],
    busy:['Computing…','正在计算…'],
    source:['Candidate','候选'],
    gate:['Validation','验收'],
    error:['EFL error','焦距偏差'],
    transmission:['Transmission','通光率'],
    noMatch:['No candidate passed the selected EFL tolerance and physical checks. Try another starting point or adjust the requirements.','没有候选同时通过焦距容差和物理检查，可更换起点或调整指标。'],
    changed:['The current prescription changed. Run this analysis again.','当前处方已改变，请重新计算。'],
    verified:['Verified candidate ready for review. Changes apply only when you choose Apply.','已得到通过检查的候选，可查看结果并决定是否应用。'],
    needMask:['Select one to six radius or thickness values to complete.','请选择 1 到 6 个待补全的半径或厚度值。']
  };
  const t = key => L(...messages[key]);
  const source = trial => ({
    hunyuan: L('Hunyuan proposal','混元生成'),
    catalogue_seed: L('Catalogue seed','镜头库起点') + ' · ' + trial.label,
    matched_topology: L('Matched structure','匹配结构') + ' · ' + trial.label,
    paraxial_synthesis: L('Paraxial synthesis','近轴公式生成') + ' · ' + trial.label,
    paraxial_estimate: L('Paraxial estimate','近轴估计')
  })[trial.source] || trial.label || '—';
  const gate = key => ({
    structure:L('Structure','结构'),
    first_order:L('EFL tolerance','焦距容差'),
    ray_trace:L('Trace','光线追迹'),
    eligible:L('Passed','通过')
  })[key] || key;
  function el(tag,text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function startingPointCards() {
    startingPoints.replaceChildren(...presets.map(item=>{
      const elements=item.surfaces.filter(s=>s.glass!=='AIR').length;
      const title=L(elements+'-element',elements+' 片式');
      const card=el('article');
      const tagline=el('p',nameOf(item.name));
      const buttons=el('div');
      const fill=el('button',L('Use specs','用此指标'));
      const open=el('button',L('Load','载入'));
      fill.type=open.type='button';
      fill.dataset.oaPreset=item.id;
      open.dataset.oaLoad=item.id;
      fill.addEventListener('click',()=>{
        clear();
        $('oa-elements').value=elements;
        $('oa-efl').value=Number((item.targetEfl/1000).toPrecision(7));
        $('oa-fno').value=Number((item.targetEfl/item.epd).toPrecision(6));
        $('oa-fov').value=2*Math.max(...item.fields);
        status.textContent=L('Specifications loaded. Choose Run to generate a candidate.','已带入指标，点击「运行」生成候选。');
      });
      open.addEventListener('click',()=>{
        load(item.id);
        location.hash='workspace';
      });
      buttons.append(fill,open);
      card.append(el('h3',title),tagline,buttons);
      return card;
    }));
  }
  function fields() {
    const design=getDesign();
    options.replaceChildren(...design.surfaces.map((surface,index)=>{
      const row=el('tr');
      row.append(el('th','S'+(index+1)),el('td',surface.glass));
      for(const key of ['radius','thickness']){
        const cell=el('td'), label=el('label'), box=el('input');
        const id=(index+1)+'/'+key;
        box.type='checkbox';
        box.checked=selection.has(id);
        box.setAttribute('aria-label','S'+(index+1)+' '+key);
        box.addEventListener('change',()=>{
          if (box.checked && selection.size>=6) {
            box.checked=false;
            status.textContent=t('needMask');
          } else if(box.checked) selection.add(id); else selection.delete(id);
          label.lastChild.textContent=box.checked?L('Missing','待补全'):f(surface[key],2);
          if(state)clear();
        });
        label.append(box,el('span',box.checked?L('Missing','待补全'):f(surface[key],2)));
        cell.append(label);
        row.append(cell);
      }
      return row;
    }));
  }
  function clear() {
    state=null; candidate=null; status.textContent='';
    summary.replaceChildren(); trials.replaceChildren(); accept.hidden=true; exportButton.hidden=true;
  }
  function setMode(next) {
    if (working) return;
    if (mode!==next) clear();
    mode=next;
    for(const button of flags) button.setAttribute('aria-pressed',String(button.dataset.oaMode===mode));
    for(const panel of ui.querySelectorAll('[data-oa-panel]')) panel.hidden=panel.dataset.oaPanel!==mode;
    $('oa-use-ai-wrap').hidden=mode==='focus';
    $('oa-tolerance-wrap').hidden=mode==='focus';
    if(mode==='complete')fields();
  }
  function report(result) {
    trials.replaceChildren();
    if (!result.trials?.length) return;
    const table=el('table');
    const head=el('thead'), header=el('tr');
    for(const title of [t('source'),t('gate'),'EFL · mm',t('error'),'RMS · µm',L('Worst-field RMS · µm','最差视场 RMS · µm'),t('transmission')])header.append(el('th',title));
    head.append(header);
    const body=el('tbody');
    for(const trial of result.trials){
      const row=el('tr');
      const start=el('td',source(trial));
      if (trial.reason) start.append(el('small',trial.reason));
      row.append(start);
      for(const text of [gate(trial.gate),f(trial.eflMm,3),finite(trial.eflErrorPct)?f(trial.eflErrorPct,2)+'%':'—',
          f(trial.rmsUm),f(trial.worstRmsUm),finite(trial.transmission)?f(trial.transmission*100,1)+'%':'—']) row.append(el('td',text));
      body.append(row);
    }
    table.append(head,body); trials.append(table);
    if (result.aiState && !['proposed','disabled'].includes(result.aiState)) {
      const note=el('p',L('The model did not supply a usable candidate. The table shows the computed alternatives.','模型没有提供可用候选。表格显示已实际计算的其他起点。'));
      note.className='small'; trials.prepend(note);
    }
  }
  function renderCandidate(result, previous) {
    summary.replaceChildren();
    report(result);
    if (!result.accepted) { status.textContent=t('noMatch'); return; }
    status.textContent=t('verified');
    const line=el('p',source(result)+' · EFL '+f(result.metrics.efl/1000,3)+' mm · f/'+f(result.metrics.fNumber)+' · RMS '+f(result.metrics.rms)+' µm');
    summary.append(line);
    if (mode==='complete') {
      const list=el('ul');
      for(const {surface,parameter} of result.mask) {
        const key=parameter==='radius'?L('radius','曲率半径'):L('thickness','厚度');
        list.append(el('li','S'+surface+' · '+key+' → '+f(result.design.surfaces[surface-1][parameter],2)+' µm'));
      }
      summary.append(list);
    } else {
      const disclosure=el('details');
      disclosure.append(el('summary',L('Review generated prescription','查看生成的处方')));
      const table=el('table');
      const header=el('tr');
      for(const title of [L('Surface','面'),L('Radius · µm','半径 · µm'),L('Thickness · µm','厚度 · µm'),L('Glass after','面后材料')])header.append(el('th',title));
      const head=el('thead');head.append(header);
      const body=el('tbody');
      result.design.surfaces.forEach((s,i)=>{
        const row=el('tr');
        for(const x of ['S'+(i+1)+(s.stop?' ★':''),f(s.radius),f(s.thickness),s.glass])row.append(el('td',x));
        body.append(row);
      });
      table.append(head,body);disclosure.append(table);summary.append(disclosure);
    }
    candidate={design:result.design,measured:result,revision:previous};
    accept.hidden=false;
    exportButton.hidden=false;
  }
  function renderFocus(result, revision) {
    summary.replaceChildren();
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 660 270');
    svg.setAttribute('role','img');
    svg.setAttribute('aria-label',L('RMS versus detector shift','RMS 随像面位移变化'));
    const x0=result.offsetUm[0], x1=result.offsetUm.at(-1);
    const y1=Math.max(1,...result.curves.flatMap(r=>r.rmsUm))*1.06;
    const px=x=>56+564*(x-x0)/(x1-x0), py=y=>223-191*y/y1;
    function obj(tag,attrs,text) {
      const node=document.createElementNS(svg.namespaceURI,tag);
      for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
      if(text!==undefined)node.textContent=text;
      svg.append(node);
    }
    for(let i=0;i<=4;i++){
      const value=y1*i/4;
      obj('line',{x1:56,x2:620,y1:py(value),y2:py(value),stroke:'#e4e9f3'});
      obj('text',{x:48,y:py(value)+4,'text-anchor':'end'},f(value,1));
    }
    for(const x of [x0,0,x1])obj('text',{x:px(x),y:243,'text-anchor':'middle'},f(x,0));
    obj('line',{x1:px(0),x2:px(0),y1:32,y2:223,stroke:'#9cabca','stroke-dasharray':'5 4'});
    obj('text',{x:8,y:20},'RMS · µm');
    obj('text',{x:338,y:264,'text-anchor':'middle'},L('Detector shift · µm','像面位移 · µm'));
    result.curves.forEach((row,i)=>obj('polyline',{points:row.rmsUm.map((v,j)=>px(result.offsetUm[j])+','+py(v)).join(' '),stroke:palette[i],fill:'none','stroke-width':2.5}));
    const legends=el('ul');
    legends.className='oa-focus-legend';
    result.curves.forEach((row,i)=>{
      const item=el('li',f(row.fieldDeg,2)+'° · '+L('best at ','最佳位移 ')+f(row.bestOffsetUm,1)+' µm');
      item.style.color=palette[i]; legends.append(item);
    });
    summary.append(el('p',L('Current RMS ','当前 RMS ')+f(result.currentRmsUm)+' µm · '+L('best sampled RMS ','扫描最小 RMS ')+f(result.bestRmsUm)+' µm · '+f(result.bestOffsetUm,1)+' µm'),svg,legends);
    status.textContent=L('Measured at the current wavelengths and fields.','已按当前波长和视场完成计算。');
    if (result.bestOffsetUm!==0) {
      const design=getDesign();
      design.surfaces.at(-1).thickness+=result.bestOffsetUm;
      candidate={design,revision};
      accept.hidden=false;
    }
  }
  function render() {
    accept.textContent=mode==='focus'?L('Verify and move detector','验证并移动像面'):L('Apply candidate','应用候选');
    run.textContent=working?t('busy'):t('start');
    if(!state)return;
    if(state.mode==='focus')renderFocus(state.result,state.revision);
    else renderCandidate(state.result,state.revision);
  }
  function number(id) { return Number($(id).value); }
  function setBusy(on) {
    working=on;
    for(const input of ui.querySelectorAll('input,select,button'))input.disabled=on;
    run.textContent=on?t('busy'):t('start');
  }
  $('oa-form').addEventListener('submit',async event=>{
    event.preventDefault();
    if (working) return;
    const design=getDesign(), revision=getRevision();
    const mask=[...selection].map(v=>{
      const [surface,parameter]=v.split('/');
      return {surface:Number(surface),parameter};
    });
    if(mode==='complete'&&!mask.length){status.textContent=t('needMask');return}
    clear();setBusy(true);status.textContent=t('busy');
    try{
      const result=mode==='focus'?await callEngine('focus_sweep',{spanUm:number('oa-span')})
        :await request({action:'lens_optiagent',mode,useAi:$('oa-use-ai').checked,
           eflTolerance:number('oa-tolerance')/100,
           ...(mode==='complete'?{design,mask}:{spec:{eflMm:number('oa-efl'),fNumber:number('oa-fno'),fullFovDeg:number('oa-fov'),
             elements:number('oa-elements'),language:getLanguage(),goal:$('oa-goal').value,
             wavelengths:$('oa-band').value==='current'?design.wavelengths:$('oa-band').value==='mono'?[.5875618]:undefined}})});
      if(getRevision()!==revision)throw Error(t('changed'));
      state={mode,result,revision};render();
      activity('OptiAgent · '+mode+' · '+(result.accepted===false?'no accepted candidate':'complete'));
    }catch(error){status.textContent=error.message;}
    finally{setBusy(false);}
  });
  exportButton.addEventListener('click',async ()=>{
    if(working||!candidate?.measured)return;
    if(candidate.revision!==getRevision()){clear();status.textContent=t('changed');return}
    const target=candidate;
    setBusy(true);
    try{
      const file=await callEngine('export',{design:target.design,format:'zemax'});
      downloadZmx(file.filename,file.content);
      status.textContent=L('ZMX exported from the verified candidate.','已从通过验证的候选导出 ZMX。');
    }catch(error){status.textContent=error.message}
    finally{setBusy(false)}
  });
  accept.addEventListener('click',async ()=>{
    if(working||!candidate)return;
    if(candidate.revision!==getRevision()){clear();status.textContent=t('changed');return}
    const target=candidate;
    setBusy(true);
    try{
      const measurement=target.measured||await callEngine('analyze',{design:target.design});
      if(getRevision()!==target.revision)throw Error(t('changed'));
      if(!measurement.physicalValidation?.passed)throw Error(L('Physical validation failed.','物理验收未通过。'));
      apply(target.design,measurement,'OptiAgent · '+mode);
      clear();
      selection.clear();fields();
      status.textContent=L('Applied to the workspace. Undo is available.','已应用到工作区，可撤销。');
    }catch(error){status.textContent=error.message}
    finally{setBusy(false)}
  });
  for(const button of flags)button.addEventListener('click',()=>{setMode(button.dataset.oaMode);render();});
  document.addEventListener('lensdesigner-language-changed',()=>{if(!working){fields();startingPointCards();render();}});
  document.addEventListener('lensdesigner-design-changed',()=>{
    if(working)return;
    selection.clear();clear();fields();
  });
  setMode(mode);
  startingPointCards();
  render();
}
