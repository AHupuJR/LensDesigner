import {fieldColor,fieldLabel} from './field-utils-20261130p3.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const fmt=(x,digits=2)=>Number.isFinite(x)?Number(x.toFixed(digits)).toString():'—';
const points=(xs,ys)=>xs.map((x,i)=>[x,ys[i]]);

function chart(series,{xLabel,yLabel,xRange,yRange,empty,bars=false}) {
  const samples=series.flatMap(row=>row.points).filter(([x,y])=>Number.isFinite(x)&&Number.isFinite(y));
  if(!samples.length)return message(empty);
  const fit=(axis,fixed)=>{
    if(fixed&&fixed[1]>fixed[0])return fixed;
    const values=samples.map(p=>p[axis]);
    const lo=Math.min(...values),hi=Math.max(...values);
    const pad=hi>lo?(hi-lo)*.07:Math.max(Math.abs(lo)*.1,.01);
    return [lo-pad,hi+pad];
  };
  const [x0,x1]=fit(0,xRange),[y0,y1]=fit(1,yRange);
  const X=x=>74+(x-x0)/(x1-x0)*432,Y=y=>206-(y-y0)/(y1-y0)*178;
  const tick=(v,span)=>fmt(v,Math.max(0,Math.min(4,2-Math.floor(Math.log10(span)))));
  let grid='',curves='';
  for(let i=0;i<=4;i++){
    const x=x0+(x1-x0)*i/4,y=y0+(y1-y0)*i/4;
    grid+=`<path class="oc-gridline" d="M74 ${Y(y)}H506 M${X(x)} 28V206"/><text x="66" y="${Y(y)+4}" text-anchor="end">${tick(y,y1-y0)}</text><text x="${X(x)}" y="225" text-anchor="middle">${tick(x,x1-x0)}</text>`;
  }
  for(const row of series){
    let path='',pen=false;
    row.points.forEach(([x,y])=>{
      if(!Number.isFinite(x)||!Number.isFinite(y)){pen=false;return}
      const cx=X(x),cy=Y(y);
      if(bars){
        const start=Y(Math.max(y0,Math.min(y1,0)));
        curves+=`<rect x="${cx-10}" y="${Math.min(cy,start)}" width="20" height="${Math.max(1,Math.abs(cy-start))}" rx="3" fill="${row.color}"><title>${esc(row.label)} · ${fmt(y,4)}</title></rect>`;
        return;
      }
      path+=`${pen?'L':'M'}${cx.toFixed(2)} ${cy.toFixed(2)}`;
      pen=true;
      if(row.points.length<=20)curves+=`<circle cx="${cx}" cy="${cy}" r="3" fill="${row.color}"><title>${esc(row.label)} · ${fmt(x,4)}, ${fmt(y,4)}</title></circle>`;
    });
    if(path)curves+=`<path class="oc-curve" d="${path}" stroke="${row.color}" ${row.dash?'stroke-dasharray="5 4"':''}/>`;
  }
  const subtitle=`${yLabel} / ${xLabel}`;
  return `<svg class="oc-plot" viewBox="0 0 530 260" role="img" aria-label="${esc(subtitle)}">${grid}<path class="oc-axis" d="M74 28V206H506"/>${curves}<text x="290" y="251" text-anchor="middle">${esc(xLabel)}</text><text transform="translate(18 117) rotate(-90)" text-anchor="middle">${esc(yLabel)}</text></svg>${legend(series.filter(row=>row.label))}`;
}

function legend(series){
  return `<div class="oc-legend">${series.map(row=>`<span><i style="--curve:${row.color};border-top-style:${row.dash?'dashed':'solid'}"></i>${esc(row.label)}</span>`).join('')}</div>`;
}

function message(text){return `<p class="oc-message">${esc(text)}</p>`}

function card(title,note,content,extra=''){
  return `<article class="oc-card" ${extra}><h3>${esc(title)}</h3>${note?`<p class="oc-note">${esc(note)}</p>`:''}${content}</article>`;
}

function positiveMax(values,floor=1){
  return values.reduce((high,n)=>Number.isFinite(n)?Math.max(high,n):high,floor);
}

function spotPlots(result,design,visible,color,L){
  const bundles=result.bundles.filter(visible);
  if(!bundles.length)return message(L('Enable a field and wavelength in the ray legend.','请在光线图例中启用至少一个视场和波长。'));
  const all=result.bundles.flatMap(b=>b.spots);
  const bound=positiveMax(all.map(([x,y])=>Math.max(Math.abs(x),Math.abs(y))),.1)*1.08;
  return `<div class="oc-spots">${design.fields.filter(field=>bundles.some(b=>b.field===field)).map(field=>{
    const label=fieldLabel(design,field),rms=result.metrics.fields.find(row=>row.field===field)?.rms;
    const marks=bundles.filter(b=>b.field===field).flatMap(b=>b.spots.map(([x,y])=>
      `<circle cx="${(79+x/bound*56).toFixed(2)}" cy="${(70-y/bound*56).toFixed(2)}" r="1.75" fill="${color(b.field,b.wavelength)}" opacity=".72"/>`
    )).join('');
    return `<figure><svg class="oc-plot oc-spot" viewBox="0 0 158 154" role="img" aria-label="${esc(label)}"><rect x="10" y="1" width="138" height="138" rx="11" fill="#f8faff"/><path class="oc-gridline" d="M23 70H135 M79 14V126 M23 14H135V126H23Z"/>${marks}<text x="79" y="151" text-anchor="middle">±${fmt(bound,2)} µm</text></svg><figcaption>${esc(label)}<small>RMS ${fmt(rms,3)} µm</small></figcaption></figure>`;
  }).join('')}</div>`;
}

function psfImage(grid,L){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=grid.length;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(grid.length,grid.length);
  grid.forEach((row,y)=>row.forEach((value,x)=>{
    const level=Math.max(0,Math.min(1,Math.log10(1+value*999)/3));
    pixels.data.set([Math.round(246-217*level),Math.round(248-187*level),Math.round(254-80*level),255],(y*grid.length+x)*4);
  }));
  ctx.putImageData(pixels,0,0);
  return `<figure class="oc-psf"><img width="${grid.length}" height="${grid.length}" src="${canvas.toDataURL()}" alt="${L('On-axis point-spread intensity map','轴上点扩散强度图')}"><figcaption><span>0</span><i></i><span>1</span></figcaption></figure>`;
}

export function diagnosticCharts(data,L){
  const d=data.diagnostics,design=data.design,unavailable=L('Calculation unavailable.','本次未能计算。');
  const line=(series,xLabel,yLabel,range={})=>chart(series,{xLabel,yLabel,empty:L('No valid samples for the selected fields.','所选视场没有有效采样。'),...range});
  const field=row=>fieldLabel(design,row.fieldDeg);
  const color=row=>fieldColor(design,row.fieldDeg);
  const halfField=L('Half-field · °','半视场 · °');
  const waves=L('Wavelength · µm','波长 · µm');
  const directions=(row,xs,label='')=>[
    {label:(label?label+' ':'')+'T',color:label?color(row):'#356fe0',points:points(xs,row.tangentialUm)},
    {label:(label?label+' ':'')+'S',color:label?color(row):'#854cdb',dash:true,points:points(xs,row.sagittalUm)}
  ];
  const fans=d.rayFans?.filter(row=>Math.abs(row.wavelengthUm-design.primary)<1e-6);
  const distortion=d.distortion?.filter(row=>Number.isFinite(row.percent));
  const last=d.wavefront?.at(-1);
  const extent=last?positiveMax(last.opdWaves.map(Math.abs),1e-9):0;
  const opd=last?`<svg class="oc-plot" viewBox="0 0 530 260" role="img" aria-label="${L('Edge-field OPD','最外视场光程差')}"><circle cx="265" cy="118" r="102" fill="#f7f9ff" stroke="#dce4f4"/>${last.pupilXY.map(([x,y],i)=>`<circle cx="${265+100*x}" cy="${118-100*y}" r="4" fill="hsl(${220-(last.opdWaves[i]/extent+1)*110} 75% 48%)"/>`).join('')}<text x="265" y="243" text-anchor="middle">${field(last)} · ±${fmt(extent,4)} λ</text></svg>`:'';
  return [
    card(L('Transverse ray fans','横向光线扇'),L('Primary wavelength · solid tangential / dashed sagittal','主波长 · 实线为子午 / 虚线为弧矢'),fans?.length?line(fans.flatMap(row=>directions(row,row.pupil,field(row))),L('Normalized pupil','归一化瞳坐标'),L('Aberration · µm','像差 · µm'),{xRange:[-1,1]}):message(unavailable)),
    card(L('Geometric encircled energy','几何包围能量'),d.encircledEnergy?.map(row=>`${field(row)} EE80 ${fmt(row.ee80Um)} µm`).join(' / '),d.encircledEnergy?.length?line(d.encircledEnergy.map(row=>({label:field(row),color:color(row),points:points(row.radiusUm,row.energy.map(v=>v*100))})),L('Radius · µm','半径 · µm'),L('Enclosed rays · %','包围光线 · %'),{yRange:[0,100]}):message(unavailable)),
    card(L('Field curvature and astigmatism','场曲与像散'),L('Parabasal focal displacement · primary wavelength','近旁轴焦面位移 · 主波长'),d.fieldCurvature?line(directions(d.fieldCurvature,d.fieldCurvature.fieldDeg),halfField,L('Focal displacement · µm','焦面位移 · µm')):message(unavailable)),
    card(L('Centroid distortion','质心畸变'),L('Difference from ideal image height f · tan(θ)','相对于理想像高 f · tan(θ) 的偏差'),distortion?.length?line([{color:'#704ad3',points:distortion.map(row=>[row.fieldDeg,row.percent])}],halfField,L('Distortion · %','畸变 · %')):message(L('Requires an off-axis field.','需要至少一个离轴视场。'))),
    card(L('Longitudinal chromatic shift','轴向色差'),L('Paraxial back-focus shift relative to the primary wavelength','近轴后焦距相对主波长的变化'),d.chromaticFocus?line([{color:'#704ad3',points:d.chromaticFocus.map(row=>[row.wavelengthUm,row.focusShiftUm])}],waves,L('Focus shift · µm','焦移 · µm')):message(unavailable)),
    card(L('Zernike coefficients','泽尼克系数'),L('15-term Fringe fit · primary wavelength','15 项 Fringe 拟合 · 主波长'),d.wavefront?line(d.wavefront.map(row=>({label:field(row),color:color(row),points:row.zernikeFringeWaves.map((x,i)=>[i+1,x])})),L('Fringe Zernike term','Fringe 泽尼克项'),L('Coefficient · waves','系数 · 波长'),{xRange:[1,15]}):message(unavailable)),
    card(L('Edge-field wavefront map','最外视场波前图'),last?`RMS ${fmt(last.rmsWaves,4)} λ · PV ${fmt(last.pvWaves,4)} λ`:'',opd||message(unavailable))
  ].join('');
}

export function setupOpticalReport({getLanguage,getDesign,getRevision,getView,callEngine,runAnalysis,activity}){
  const $=id=>document.getElementById(id),L=(en,zh)=>getLanguage()==='zh'?zh:en;
  const full=$('report-diagnostics'),focus=$('report-focus');
  let base=null,optimization=null,diag=null,diagJob=null,focusData=null,focusJob=null,phase='idle',failure='',focusError='',diagError='';
  let currentRevision=getRevision();
  let rendered=null;
  function state(){
    $('report-status').dataset.state=phase;
    $('report-status').textContent={
      idle:L('Run analysis to calculate the current prescription.','运行分析，计算当前镜头处方。'),
      loading:L('Calculating the current prescription…','正在计算当前镜头处方…'),
      error:failure,
      ready:L('Current prescription · LensDesigner','当前镜头处方 · LensDesigner')
    }[phase];
    $('report-run').disabled=phase==='loading';
    $('report').disabled=!base||phase==='loading';
    full.disabled=!!diagJob||!base||phase==='loading';
    focus.disabled=!!focusJob||!base||phase==='loading';
    $('report-advanced-status').textContent=diagJob?L('Tracing aberrations and sampling the wavefront…','正在计算像差与波前采样…'):diagError||(diag?.warnings||[]).join(' · ');
    $('report-focus-status').textContent=focusJob?L('Scanning the image plane…','正在扫描像面…'):focusError;
  }
  function render(){
    state();
    const {design,visible,color,filterKey,colorMode}=getView();
    const keys=[base,optimization,diag,focusData,design,filterKey,getLanguage()];
    if(rendered?.every((item,i)=>keys[i]===item))return;
    rendered=keys;
    const run=L('Calculate the current prescription to show this chart.','计算当前处方后显示图表。');
    const noData=L('No valid samples.','没有有效采样。');
    const line=(series,xLabel,yLabel,range={})=>chart(series,{xLabel,yLabel,empty:noData,...range});
    const seriesForFields=(rows,value)=>rows.map(row=>({label:fieldLabel(design,row.field),color:fieldColor(design,row.field),points:[[row.field,value(row)]]}));
    const fmtRMS=x=>fmt(x,3)+' µm';
    const primaryCurves=base?.mtf?.filter(row=>visible({field:row.field,wavelength:design.primary}));
    const compare=optimization?.before?.metrics;
    const m=base?.metrics;
    const fieldAxis=L('Normalized field · H','归一化视场 · H');
    const maxField=Math.max(...design.fields)||1;
    const visibleBundles=base?.bundles.filter(visible)||[];
    const spotLegend=colorMode==='field'
      ?design.fields.filter(field=>visibleBundles.some(b=>b.field===field)).map(field=>({label:fieldLabel(design,field),color:color(field,design.primary)}))
      :design.wavelengths.filter(wave=>visibleBundles.some(b=>b.wavelength===wave)).map(wave=>({label:fmt(wave,4)+' µm',color:color(0,wave)}));
    let compareBody=message(L('Run an optimization to compare measured results.','运行优化后显示实算前后对比。'));
    if(compare&&m){
      const names=[L('Before','优化前'),L('After','优化后')];
      const beforeByField=new Map(compare.fields.map(row=>[row.field,row.rms]));
      const worst=metrics=>Math.max(...metrics.fields.map(row=>row.rms));
      compareBody=`<div class="oc-summary"><strong>RMS ${fmtRMS(compare.rms)} → ${fmtRMS(m.rms)}</strong><span>${L('Worst field','最差视场')} ${fmtRMS(worst(compare))} → ${fmtRMS(worst(m))}</span><span>EFL ${fmt(compare.efl/1000,3)} → ${fmt(m.efl/1000,3)} mm</span></div>`;
      compareBody+=line([
        {label:names[0],color:'#a162cf',dash:true,points:m.fields.map(row=>[row.field/maxField,beforeByField.get(row.field)])},
        {label:names[1],color:'#326cdb',points:m.fields.map(row=>[row.field/maxField,row.rms])}
      ],fieldAxis,'RMS · µm',{xRange:[0,1]});
    }
    if(optimization?.refinement?.searchLimited){
      compareBody+=message(L('Time limit reached. Showing the best verified result from this run.','搜索达到时间上限，显示本次通过验证的最佳结果。'));
    }
    const rmsSeries=m?.fields.filter(row=>base.bundles.some(b=>b.field===row.field&&visible(b)))||[];
    const fieldRms=rmsSeries.length?line([
      {color:'#8195c7',points:rmsSeries.map(row=>[row.field/maxField,row.rms])},
      ...seriesForFields(rmsSeries,row=>row.rms).map(row=>({...row,points:row.points.map(([f,y])=>[f/maxField,y])}))
    ],fieldAxis,'RMS · µm',{xRange:[0,1],yRange:[0,positiveMax(rmsSeries.map(row=>row.rms),.1)*1.12]}):message(base?noData:run);
    const mtfSeries=(primaryCurves||[]).flatMap(row=>['tangential','sagittal'].map((direction,i)=>({
      label:fieldLabel(design,row.field)+(i?' S':' T'),color:fieldColor(design,row.field),dash:!!i,
      points:points(row.frequency.map(x=>x*1000),row[direction])
    })));
    const fieldHistory=optimization?.history?.map((row,i)=>[row.step??i,row.rms])||[];
    const monochromatic=design.fields.map(field=>({
      label:fieldLabel(design,field),color:fieldColor(design,field),
      points:visibleBundles.filter(b=>b.field===field).map(b=>[b.wavelength,b.rms]).sort(([a],[b])=>a-b)
    })).filter(row=>row.points.length);
    const lateralColor=design.wavelengths.filter(wave=>wave!==design.primary).map((wave,i)=>({
      label:fmt(wave,4)+' µm',color:['#3165d4','#8d50cf','#189574','#a45d16'][i],
      points:visibleBundles.filter(b=>b.wavelength===wave).map(b=>{
        const primary=base?.bundles.find(row=>row.field===b.field&&row.wavelength===design.primary);
        return [b.field/maxField,primary?b.centroid[1]-primary.centroid[1]:null];
      }).sort(([a],[b])=>a-b)
    })).filter(row=>row.points.length);
    $('report-basic-grid').innerHTML=[
      card(L('Spot diagrams','点列图'),L('Multi-wavelength samples · common scale and centroid within each field','多波长采样 · 各视场使用相同尺度，每个视场以内共用质心'),base?.bundles?spotPlots(base,design,visible,color,L)+legend(spotLegend):message(run)),
      card(L('Modulation transfer · MTF','调制传递函数 · MTF'),L('Primary wavelength · solid tangential / dashed sagittal','主波长 · 实线为子午 / 虚线为弧矢'),mtfSeries.length?line(mtfSeries,L('Spatial frequency · cycles/mm','空间频率 · 周期/mm'),'MTF',{yRange:[0,1],xRange:[0,positiveMax(mtfSeries.flatMap(row=>row.points.map(p=>p[0])),.01)]}):message(base?L('MTF is unavailable for the current prescription or field selection.','当前处方或所选视场没有可用的 MTF。'):run)),
      card(L('Point spread function · PSF','点扩散函数 · PSF'),L('On-axis scalar FFT · primary wavelength · logarithmic display','轴上标量 FFT · 主波长 · 对数色阶'),base?.psf?.length?psfImage(base.psf,L):message(base?L('The engine returned no PSF for this prescription.','引擎未返回当前处方的 PSF。'):run)),
      card(L('RMS by field','分视场 RMS'),L('Polychromatic RMS spot radius','多波长 RMS 光斑半径'),fieldRms),
      card(L('RMS by wavelength','分波长 RMS'),L('Spot radius relative to each wavelength’s own centroid','光斑半径以各波长自身质心为基准'),monochromatic.length?line(monochromatic,L('Wavelength · µm','波长 · µm'),'RMS · µm'):message(base?noData:run)),
      card(L('Lateral color','横向色差'),L('Meridional image-height shift relative to the primary wavelength','子午方向像高相对主波长的偏移'),lateralColor.length?line(lateralColor,fieldAxis,L('Image-height shift · µm','像高偏移 · µm'),{xRange:[0,1]}):message(base?L('Enable a secondary wavelength to show lateral color.','请启用至少一个非主波长。'):run)),
      card(L('Optimization comparison','优化前后对比'),L('Accepted steps must meet focal-length and ray checks and improve both RMS metrics.','通过焦距与通光检查后，同时比较整体和最差视场的 RMS。'),compareBody),
      card(L('Optimization history','优化轨迹'),L('RMS at verified optimization steps','通过验证的各步 RMS'),fieldHistory.length?line([
        {label:L('Overall RMS','整体 RMS'),color:'#704ad3',points:fieldHistory},
        ...(optimization.history.some(row=>Number.isFinite(row.worstRms))?[{
          label:L('Worst-field RMS','最差视场 RMS'),color:'#3165d4',dash:true,
          points:optimization.history.map((row,i)=>[row.step??i,row.worstRms])
        }]:[])
      ],L('Verified step','验证步数'),'RMS · µm'):message(L('Run an optimization to record its progress.','运行优化后显示迭代轨迹。')))
    ].join('');
    $('report-advanced-grid').innerHTML=diag?diagnosticCharts(diag,L):'';
    $('report-focus-grid').innerHTML=focusData?card(L('Through-focus RMS','离焦 RMS 曲线'),L('Positive offset moves the detector away from the last lens surface','正位移表示像面远离最后一片镜片'),line(focusData.curves.map(row=>({
      label:fieldLabel(design,row.fieldDeg),color:fieldColor(design,row.fieldDeg),
      points:points(focusData.offsetUm,row.rmsUm)
    })),L('Image-plane offset · µm','像面位移 · µm'),'RMS · µm')):'';
  }
  async function diagnostics(){
    if(diag)return diag;
    if(diagJob)return diagJob;
    const rev=getRevision();
    diagError='';
    const job=callEngine('diagnostics',{design:getDesign()});
    diagJob=job;
    state();
    try{
      const value=await job;
      if(rev!==getRevision())throw Error(L('The prescription changed. Recalculate its diagnostics.','处方已改变，请重新计算高级诊断。'));
      diag=value;
      return value;
    }catch(error){if(rev===getRevision())diagError=error.message;throw error}
    finally{if(diagJob===job)diagJob=null;render()}
  }
  full.onclick=()=>diagnostics().then(value=>activity('Report diagnostics · '+value.elapsedMs+' ms')).catch(()=>{});
  focus.onclick=async()=>{
    const rev=getRevision(),spanUm=$('report-focus-span').valueAsNumber;
    if(!Number.isFinite(spanUm)||spanUm<10||spanUm>10000){
      focusError=L('Enter a scan range from 10 to 10,000 µm.','请输入 10 至 10,000 µm 的扫描范围。');state();return;
    }
    focusError='';
    const job=callEngine('focus_sweep',{spanUm,design:getDesign()});
    focusJob=job;
    state();
    try{const value=await job;if(rev===getRevision())focusData=value}
    catch(error){if(rev===getRevision())focusError=error.message}
    finally{if(focusJob===job)focusJob=null;render()}
  };
  $('report-run').onclick=()=>runAnalysis().catch(error=>{
    if(phase!=='idle'&&phase!=='loading'){phase='error';failure=error.message;state()}
  });
  return {
    diagnostics,
    update(result){
      if(result!==base){
        base=result;
        if(result?.before?.metrics)optimization=result;
        if(!result){optimization=null;diag=null;focusData=null;diagJob=null;focusJob=null;focusError='';diagError='';phase='idle'}
        else phase='ready';
      }
      render();
    },
    change(){
      if(currentRevision===getRevision())return;
      currentRevision=getRevision();
      diag=null;focusData=null;diagJob=null;focusJob=null;focusError='';diagError='';render();
    },
    setPhase(next,error=''){phase=next;failure=error;render()}
  };
}
