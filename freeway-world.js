import * as T from './vendor/three.module.min.js';
import { BARRIER_FACE } from './driving.js';
import { FORK_DISTANCE, ROUTE_SIGNS } from './route.js';
import { makeExitSign } from './route-signs.js';
import { rampEntrance } from './cash-run.js';

export function moveRoad(road,frame) {
  const {position,uv}=road.geometry.attributes;
  for(let i=0;i<position.count;i++) {
    const point=frame.point((uv.getX(i)-.5)*22.7,uv.getY(i)*1050-160);
    position.setXYZ(i,point.x,0,point.z);
  }
  position.needsUpdate=true;
}

function createSign(sign) {
  const texture=new T.CanvasTexture(makeExitSign(sign));
  texture.colorSpace=T.SRGBColorSpace;
  const panel=new T.Mesh(new T.PlaneGeometry(9.2,3.3),new T.MeshBasicMaterial({map:texture}));
  panel.position.set(4.8,7.1,.13);
  const group=new T.Group();
  group.add(panel);
  const steel=new T.MeshBasicMaterial({color:0x596678});
  const beam=(w,h,d,x,y,z)=>{
    const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),steel);
    mesh.position.set(x,y,z);
    group.add(mesh);
  };
  beam(23,.22,.25,0,8.85,0);
  for(const side of [-1,1]) beam(.24,8.9,.24,side*11.4,4.45,0);
  if(sign.isSplit) {
    const branch=new T.CanvasTexture(makeExitSign({name:'I-5 North',secondary:'Santa Ana',label:'↖'}));
    branch.colorSpace=T.SRGBColorSpace;
    const branchPanel=new T.Mesh(new T.PlaneGeometry(8,2.875),new T.MeshBasicMaterial({map:branch}));
    branchPanel.position.set(-5.2,7.1,.13);
    group.add(branchPanel);
  }
  return group;
}

function disposeSign(sign) {
  const materials=new Set();
  sign.traverse(mesh=>{
    if(!mesh.isMesh) return;
    mesh.geometry.dispose();
    materials.add(mesh.material);
  });
  for(const material of materials) {
    material.map?.dispose();
    material.dispose();
  }
}

export class FreewayScenery {
  constructor(scene) {
    this.scene=scene;
    this.signs=new Map();
    this.barriers=[];
    for(const side of [-1,1]) {
      for(const top of [false,true]) {
        const geometry=new T.PlaneGeometry(1,1,1,78);
        const mesh=new T.Mesh(geometry,new T.ShaderMaterial({
          side:T.DoubleSide,uniforms:{travel:{value:0},cap:{value:Number(top)}},
          vertexShader:`
            varying vec2 coord;
            varying float dist;
            void main(){
              coord=uv;
              vec4 v=modelViewMatrix*vec4(position,1.);
              dist=abs(v.z);
              gl_Position=projectionMatrix*v;
            }
          `,
          fragmentShader:`
            uniform float travel,cap;
            varying vec2 coord;
            varying float dist;
            void main(){
              float y=coord.x,z=coord.y*780.-120.+travel;
              float d=abs(mod(z+24.,48.)-24.);
              float pool=1./(1.+d*d*.017);
              float joint=1.-smoothstep(.008,.035+fwidth(z)*.32,abs(mod(z,6.)-3.));
              vec2 grit=floor(vec2(y*81.,z*106.));
              float grain=fract(sin(dot(grit,vec2(41.,67.)))*3711.56);
              vec3 color=vec3(.175,.191,.21)+vec3(.162,.132,.095)*pool;
              color*=mix(.5+.51*sqrt(y),1.38,cap);
              color+=(grain-.5)*.064*(1.-smoothstep(6.,30.,dist));
              color*=1.-joint*.4;
              gl_FragColor=vec4(mix(color,vec3(.19,.22,.259),smoothstep(40.,420.,dist)),1.);
            }`
        }));
        mesh.frustumCulled=false;
        scene.add(mesh);
        this.barriers.push({side,top,geometry,mesh});
      }
    }
    const material=new T.ShaderMaterial({
      side:T.DoubleSide,
      vertexShader:`
        varying vec2 layoutUV;
        void main(){layoutUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
      `,
      fragmentShader:`
        varying vec2 layoutUV;
        void main(){
          float edge=1.-smoothstep(.003,.011,min(layoutUV.x,1.-layoutUV.x));
          float stripe=1.-smoothstep(.004,.012,min(abs(layoutUV.x-.333),abs(layoutUV.x-.667)));
          float dash=1.-step(.42,fract(layoutUV.y*52.));
          vec3 c=mix(vec3(.091,.106,.13),vec3(.34,.38,.42),max(edge*.8,stripe*dash));
          gl_FragColor=vec4(c,1.);
        }
      `,
    });
    // Reflective markers on the joints of the concrete barrier.
    this.strips=[-1,1].map(side=>{
      const geometry=new T.PlaneGeometry(1,1,1,78);
      const mesh=new T.Mesh(geometry,new T.ShaderMaterial({
        transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,
        uniforms:{travel:{value:0},side:{value:side}},
        vertexShader:`
          uniform float travel;
          varying vec2 strip; varying float meters; varying float depth;
          void main(){
            strip=uv; meters=uv.y*780.-120.+travel;
            vec4 view=modelViewMatrix*vec4(position,1.);
            depth=-view.z;
            gl_Position=projectionMatrix*view;
          }
        `,
        fragmentShader:`
          uniform float side;
          varying vec2 strip; varying float meters; varying float depth;
          void main(){
            float across=abs(strip.x-.5)*2.;
            float gap=abs(mod(meters,12.)-6.);
            float height=1.-smoothstep(.24,.47,across);
            float marker=1.-smoothstep(.05,.12+depth*.001,gap);
            vec3 color=side<0. ? vec3(1.,.65,.16) : vec3(.94,.96,1.);
            float halo=exp(-gap*gap*12.-across*across*3.);
            gl_FragColor=vec4(color*(height*marker+halo*.20)*exp(-depth*.006),1.);
          }
        `,
      }));
      mesh.frustumCulled=false;
      mesh.renderOrder=2;
      scene.add(mesh);
      return {side,geometry,mesh};
    });
    this.branch=new T.Mesh(new T.PlaneGeometry(1,1,1,52),material);
    this.branch.frustumCulled=false;
    this.branch.visible=false;
    scene.add(this.branch);
  }

  setVisible(visible) {
    for(const {mesh} of [...this.barriers,...this.strips]) mesh.visible=visible;
    if(visible) return;
    this.branch.visible=false;
    for(const object of this.signs.values()) {
      this.scene.remove(object);
      disposeSign(object);
    }
    this.signs.clear();
  }

  update(frame,distance,ramps=[]) {
    for(const {side,top,geometry,mesh} of this.barriers) {
      mesh.material.uniforms.travel.value=distance%4800;
      const {position,uv}=geometry.attributes;
      for(let i=0;i<position.count;i++) {
        const outer=uv.getX(i);
        const x=side*(BARRIER_FACE+(top ? outer*.28 : 0));
        const ahead=uv.getY(i)*780-120;
        const opening=side===1 && rampEntrance(ramps,distance+ahead);
        const y=opening ? -.8 : top ? .53 : outer*.53;
        const point=frame.point(x,ahead);
        position.setXYZ(i,point.x,y,point.z);
      }
      position.needsUpdate=true;
    }
    for(const {side,geometry,mesh} of this.strips) {
      mesh.material.uniforms.travel.value=distance;
      const {position,uv}=geometry.attributes;
      for(let i=0;i<position.count;i++) {
        const ahead=uv.getY(i)*780-120;
        const opening=side===1 && rampEntrance(ramps,distance+ahead);
        const point=frame.point(side*(BARRIER_FACE-.012),ahead);
        position.setXYZ(i,point.x,opening ? -.8 : .28+uv.getX(i)*.24,point.z);
      }
      position.needsUpdate=true;
    }
    for(const [sign,object] of this.signs) {
      if(sign.at>=distance-125 && sign.at<=distance+710) continue;
      this.scene.remove(object);
      disposeSign(object);
      this.signs.delete(sign);
    }
    for(const sign of ROUTE_SIGNS) {
      const ahead=sign.at-distance;
      if(ahead<-125 || ahead>710) continue;
      let object=this.signs.get(sign);
      if(!object) {
        object=createSign(sign);
        this.signs.set(sign,object);
        this.scene.add(object);
      }
      const point=frame.point(0,ahead);
      object.position.set(point.x,0,point.z);
      object.rotation.y=point.yaw;
    }
    this.branch.visible=distance>FORK_DISTANCE-750 && distance<FORK_DISTANCE+1450;
    if(!this.branch.visible) return;
    const {position,uv}=this.branch.geometry.attributes;
    for(let i=0;i<position.count;i++) {
      const along=uv.getY(i)*1400;
      const point=frame.branch(along);
      const next=frame.branch(along+3);
      const angle=Math.atan2(next.x-point.x,-(next.z-point.z));
      const width=(uv.getX(i)-.5)*13*Math.min(1,(along+3)/115);
      position.setXYZ(i,point.x+Math.cos(angle)*width,-.008,point.z+Math.sin(angle)*width);
    }
    position.needsUpdate=true;
  }
}
