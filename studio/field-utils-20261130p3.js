export const FIELD_COLORS=['#e14d69','#3a6fd5','#229d7b','#845ec1','#d49726'];
export function toFieldAngles(fullFov,positions){
 if(!Number.isFinite(fullFov)||fullFov<0||fullFov>160||!Array.isArray(positions)||positions.length<1||positions.length>5||positions.some(x=>!Number.isFinite(x)||x<0||x>1)||new Set(positions).size!==positions.length)throw Error('Use a full FOV from 0–160° and unique normalized positions from 0–1.');
 if(fullFov===0){if(positions.length!==1||positions[0]!==0)throw Error('For zero FOV use the on-axis position 0 only.');return [0]}
 if(!positions.includes(1))throw Error('Include position 1 for the edge of the specified FOV.');
 return [...positions].sort((a,b)=>a-b).map(x=>Number((x*fullFov/2).toPrecision(12)));
}
export function sampling(design){
 const max=Math.max(...design.fields),fullFovDeg=max*2;
 return {fullFovDeg,positions:design.fields.map(x=>max?Number((x/max).toPrecision(8)):0)};
}
export function withSampling(design,fullFov,positions){
 design.fields=toFieldAngles(fullFov,positions);design.fieldSampling={convention:'normalized-angle',fullFovDeg:fullFov,positions:[...positions].sort((a,b)=>a-b)};return design;
}
export function fieldLabel(design,field){const max=Math.max(...design.fields),h=max?field/max:0;return `H=${Number(h.toPrecision(3))} · ${Number(field.toPrecision(5))}°`}
export function fieldColor(design,field){return FIELD_COLORS[Math.max(0,design.fields.indexOf(field))%FIELD_COLORS.length]}
