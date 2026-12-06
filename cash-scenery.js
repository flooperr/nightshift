import * as T from './vendor/three.module.min.js';
import { RAMP_HALF_WIDTH, rampCenter, rampSign } from './cash-run.js';
import { makeExitSign } from './route-signs.js';

const roadMaterial=new T.ShaderMaterial({
  side:T.DoubleSide,
  vertexShader:`
    varying vec2 roadUV;
    void main(){roadUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
  `,
  fragmentShader:`
    varying vec2 roadUV;
    void main(){
      float edge=1.-smoothstep(.010,.027,min(roadUV.x,1.-roadUV.x));
      float dash=1.-step(.47,fract(roadUV.y*39.));
      float center=1.-smoothstep(.007,.016,abs(roadUV.x-.5));
      float line=abs(roadUV.y-.971);
      float gate=(1.-smoothstep(.009,.014,line))*(.45+.52*step(.5,fract(roadUV.x*12.)));
      vec3 color=mix(vec3(.12,.16,.21),vec3(.32,.78,.87),edge*.74+center*dash*.19+gate*.69);
      gl_FragColor=vec4(color,1.);
    }
  `,
});
const railMaterial=new T.MeshBasicMaterial({color:0x456071,side:T.DoubleSide});

function signMesh(finish,ramp) {
  const texture=new T.CanvasTexture(makeExitSign(rampSign(ramp,finish)));
  texture.colorSpace=T.SRGBColorSpace;
  return new T.Mesh(new T.PlaneGeometry(7.8,2.8),new T.MeshBasicMaterial({map:texture,side:T.DoubleSide}));
}

function strip(material,segments) {
  const mesh=new T.Mesh(new T.PlaneGeometry(1,1,1,segments),material);
  mesh.frustumCulled=false;
  return mesh;
}

function moveStrip(mesh,frame,distance,ramp,railSide=0) {
  const {position,uv}=mesh.geometry.attributes;
  const begin=railSide===-1 ? ramp.entryEnd : ramp.start;
  for(let i=0;i<position.count;i++) {
    const along=begin+uv.getY(i)*(ramp.finish+10-begin);
    const across=railSide || uv.getX(i)*2-1;
    const x=rampCenter(ramp,along)+across*RAMP_HALF_WIDTH;
    const point=frame.point(x,along-distance);
    position.setXYZ(i,point.x,railSide ? .03+uv.getX(i)*.47 : .018,point.z);
  }
  position.needsUpdate=true;
}

export class CashScenery {
  constructor(scene) {
    this.scene=scene;
    this.active=new Map();
  }

  update(frame,distance,ramps) {
    for(const [ramp,meshes] of this.active) {
      if(ramps.includes(ramp)) continue;
      for(const mesh of meshes) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        if(mesh.material.map) {
          mesh.material.map.dispose();
          mesh.material.dispose();
        }
      }
      this.active.delete(ramp);
    }
    for(const ramp of ramps) {
      if(!this.active.has(ramp)) {
        const meshes=[strip(roadMaterial,54),strip(railMaterial,42),strip(railMaterial,34),
          signMesh(false,ramp),signMesh(true,ramp)];
        this.scene.add(...meshes);
        this.active.set(ramp,meshes);
      }
      const [road,outer,inner,entrySign,finishSign]=this.active.get(ramp);
      moveStrip(road,frame,distance,ramp);
      moveStrip(outer,frame,distance,ramp,1);
      moveStrip(inner,frame,distance,ramp,-1);
      for(const [mesh,x,at,y] of [
        [entrySign,7.7,ramp.start-29,5.0],
        [finishSign,rampCenter(ramp,ramp.finish),ramp.finish,3.8],
      ]) {
        const point=frame.point(x,at-distance);
        mesh.position.set(point.x,y,point.z);
        mesh.rotation.y=point.yaw;
      }
    }
  }
}
