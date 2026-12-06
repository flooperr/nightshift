import * as T from './vendor/three.module.min.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
import { TRAFFIC_MODELS } from './traffic-visuals.js';

function hull(rings) {
  const points=rings.flat();
  const sides=rings[0].length;
  const indices=[];
  for(let i=1;i<sides-1;i++) indices.push(0,i+1,i);
  for(let ring=0;ring<rings.length-1;ring++) {
    for(let i=0;i<sides;i++) {
      const a=ring*sides+i,b=ring*sides+(i+1)%sides;
      indices.push(a,b,b+sides,a,b+sides,a+sides);
    }
  }
  const end=points.length-sides;
  for(let i=1;i<sides-1;i++) indices.push(end,end+i,end+i+1);
  const indexed=new T.BufferGeometry();
  indexed.setAttribute('position',new T.Float32BufferAttribute(points.flat(),3));
  indexed.setIndex(indices);
  const geometry=indexed.toNonIndexed();
  indexed.dispose();
  geometry.computeVertexNormals();
  return geometry;
}

function bodyRing(w,z,base,top) {
  return [[-w*.78,base,z],[w*.78,base,z],[w,base+.19,z],[w*.94,top-.075,z],
    [w*.80,top,z],[-w*.80,top,z],[-w*.94,top-.075,z],[-w,base+.19,z]];
}

function cabinRing(w,z,base,top,topWidth) {
  return [[-w,base,z],[w,base,z],[topWidth,top,z],[-topWidth,top,z]];
}

function combine(parts) {
  const geometry=mergeGeometries(parts);
  parts.forEach(part=>part.dispose());
  return geometry;
}

export function lightTrafficBodies() {
  const paint=new T.MeshLambertMaterial({name:'Paint',color:0xffffff});
  const glass=new T.MeshLambertMaterial({color:0x23374a});
  const tires=new T.MeshBasicMaterial({color:0x10151d});
  const tail=new T.MeshBasicMaterial({color:0xd93350});
  const head=new T.MeshBasicMaterial({color:0xb7d7ff});
  return TRAFFIC_MODELS.map(model=>{
    const {width:w,length:l,deck:d,roof,back,roofBack,roofFront,glassFront,lamps}=model;
    const body=hull([
      bodyRing(w*.78,-l,.29,d-.12), bodyRing(w*.99,-l+.40,.22,d+.03),
      bodyRing(w,-.55,.21,d+.06), bodyRing(w,.95,.22,d+.035),
      bodyRing(w*.95,l-.17,.26,d), bodyRing(w*.81,l,.30,d-.10),
    ]);
    const cabin=hull([
      cabinRing(w*.74,-glassFront,d,d+.06,w*.68),
      cabinRing(w*.76,-roofFront,d+.02,roof,w*.59),
      cabinRing(w*.77,-roofBack,d+.02,roof-.02,w*.62),
      cabinRing(w*.76,-back,d,d+.085,w*.72),
    ]);
    const wheels=[], tailLights=[], headLights=[];
    const tall=lamps==='upright';
    const radius=model.name==='pickup'||model.name==='suv'?.35:.31;
    for(const side of [-1,1]) {
      for(const axle of [-1,1]) {
        wheels.push(new T.CylinderGeometry(radius,radius,.25,8,1)
          .rotateZ(Math.PI*.5).translate(side*w*.83,radius,axle*l*.61));
      }
      tailLights.push(new T.BoxGeometry(tall?.15:.40,tall?.21:.085,.034)
        .translate(side*(tall?.70:.53)*w,d-(tall?.21:.12),l+.012));
      headLights.push(new T.BoxGeometry(.32,.082,.034).translate(side*.58*w,d-.16,-l-.012));
    }
    if(lamps==='bar') tailLights.push(new T.BoxGeometry(w*.78,.035,.038).translate(0,d-.11,l+.016));
    return [
      {geometry:body,material:paint},{geometry:cabin,material:glass},
      {geometry:combine(wheels),material:tires},{geometry:combine(tailLights),material:tail},
      {geometry:combine(headLights),material:head},
    ];
  });
}
