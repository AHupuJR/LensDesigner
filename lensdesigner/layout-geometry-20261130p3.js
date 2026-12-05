// Draw the submitted physical apertures; never enlarge them to hide clipping.
function inside(point,polygon,tolerance){
 let odd=false;
 for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const a=polygon[j],b=polygon[i],dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
  const t=length?Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/length)):0;
  if(Math.hypot(point[0]-a[0]-t*dx,point[1]-a[1]-t*dy)<=tolerance)return true;
  if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])odd=!odd;
 }return odd;
}
export function prepareLayout(rows,end,paths,sag){
 const lenses=[];
 for(let i=0;i<rows.length-1;i++){
  const a=rows[i],b=rows[i+1];if(a.glass==='AIR')continue;
  const profile=[];
  for(let j=0;j<=128;j++){const y=a.semiDiameter*(2*j/128-1);profile.push([a.z+sag(a,y),y])}
  for(let j=128;j>=0;j--){const y=b.semiDiameter*(2*j/128-1);profile.push([b.z+sag(b,y),y])}
  lenses.push({index:i,frontAperture:a.semiDiameter,backAperture:b.semiDiameter,profile});
 }
 const tolerance=Math.max(1e-5,Math.abs(end)*2e-6);
 const transmitted=paths.filter(ray=>ray.points.length===rows.length+2&&ray.points.every(p=>p.every(Number.isFinite))&&lenses.every(l=>{
  if(!l.profile.every(p=>p.every(Number.isFinite)))return false;
  const a=ray.points[l.index+1],b=ray.points[l.index+2];
  if(Math.abs(a[1])>l.frontAperture+tolerance||Math.abs(b[1])>l.backAperture+tolerance)return false;
  const front=rows[l.index],back=rows[l.index+1];
  if(Math.abs(a[0]-front.z-sag(front,a[1]))>tolerance||Math.abs(b[0]-back.z-sag(back,b[1]))>tolerance)return false;
  for(let j=1;j<16;j++){const t=j/16;if(!inside([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])],l.profile,tolerance))return false}
  return true;
 }));
 const extent=Math.max(...rows.map(s=>s.semiDiameter),...transmitted.flatMap(r=>r.points.map(p=>Math.abs(p[1]))),1);
 return {lenses,paths:transmitted,extent,blocked:paths.length-transmitted.length};
}
