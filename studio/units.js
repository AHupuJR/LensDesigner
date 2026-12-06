// Project geometry and wavelengths use micrometres. Optiland's native adapter
// uses mm geometry and nm project wavelengths; conversions happen only here.
const copy=x=>structuredClone(x);
const UM_UNITS={length:'um',wavelength:'um',spatialFrequency:'cycles/um'};
function isUm(d){
 if(!d?.units)return false;
 if(d.units.length==='um'&&d.units.wavelength==='um')return true;
 if(d.units.length==='mm'&&d.units.wavelength==='nm')return false;
 throw Error('Unsupported project units.');
}
function convertDesign(input,toUm){
 const d=copy(input),already=isUm(d);
 if(already===toUm)return d;
 const length=toUm?1000:.001,wave=toUm?.001:1000;
 for(const key of ['epd','targetEfl'])if(typeof d[key]==='number')d[key]*=length;
 for(const s of d.surfaces||[]){
  for(const key of ['radius','thickness','semiDiameter'])if(typeof s[key]==='number')s[key]*=length;
  if(s.coefficients)s.coefficients=s.coefficients.map((c,i)=>c*Math.pow(length,1-2*(i+1)));
 }
 d.wavelengths=d.wavelengths.map(w=>w*wave);d.primary*=wave;
 if(d.colors)d.colors=Object.fromEntries(Object.entries(d.colors).map(([w,c])=>[Number(w)*wave,c]));
 d.units=toUm?copy(UM_UNITS):{length:'mm',wavelength:'nm'};
 return d;
}
const normalizeDesign=d=>convertDesign(d,true);
const toNative=d=>convertDesign(d,false);
function metricUm(m){if(!m)return m;const r=copy(m);for(const k of ['efl','track'])if(typeof r[k]==='number')r[k]*=1000;return r;}
function fromNative(value){
 const r=copy(value);if(!r||typeof r!=='object')return r;
 r.units=copy(UM_UNITS);
 if(r.design)r.design=normalizeDesign(r.design);
 if(r.metrics)r.metrics=metricUm(r.metrics);
 if(r.before?.metrics){r.before.metrics=metricUm(r.before.metrics);r.before.units=copy(UM_UNITS);}
 for(const b of r.bundles||[]){b.wavelength/=1000;if(b.centroid)b.centroid=b.centroid.map(x=>x*1000);if(b.paths)b.paths=b.paths.map(path=>path.map(point=>point.map(x=>x*1000)));}
 for(const c of r.mtf||[])c.frequency=c.frequency.map(x=>x/1000);
 if(typeof r.cutoff==='number')r.cutoff/=1000;
 for(const h of r.history||[])if(typeof h.efl==='number')h.efl*=1000;
 if(r.sampling)Object.assign(r.sampling,{geometry:'um',wavelengths:'um',spatialFrequency:'cycles/um'});
 if(r.before?.sampling)Object.assign(r.before.sampling,{geometry:'um',wavelengths:'um',spatialFrequency:'cycles/um'});
 if(r.handoff){
  const h=r.handoff;h.nativeLengthUnit=h.units||'mm';h.units='um';h.projectUnits=copy(UM_UNITS);
  h.wavelengthUnit='um in project JSON; native file follows vendor conventions';
  for(const k of ['targetEfl','epd'])if(typeof h[k]==='number')h[k]*=1000;
  if(h.wavelengths)h.wavelengths=h.wavelengths.map(x=>x/1000);
 }
 return r;
}
export {UM_UNITS,isUm,normalizeDesign,toNative,fromNative};
