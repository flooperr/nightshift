import { BLOCK,buildBlock,crossing } from './districts.js';
import { cabinExposure, reflectedLight, underbodyShadow } from './illumination.js';
import { landscape } from './landscape.js';
import * as T from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
import { clamp, ease, trafficBlinker, MAX_TRAFFIC_COUNT, MAX_SPEED, PLAYER_CAR_SCALE } from './driving.js';
import { SceneMirrors, PLAYER_EXTERIOR_LAYER } from './scene-mirrors.js';
import { cockpitFov, driverFraming, DRIVER_HEIGHT, DOWN_SLOPE, DRIVER_SEAT_X } from './cockpit-camera.js';
import { TRAFFIC_MODELS, trafficModel, SPORT_INDEX, rimCenter, rollingAlloy } from './traffic-visuals.js';
import { GLASS_LAYER, loadCockpit } from './cockpit.js';
import { routeFrame } from './route.js';
import { FreewayScenery, moveRoad } from './freeway-world.js';
import { cashRampsNear, freewayPoleX } from './cash-run.js';
import { CashScenery } from './cash-scenery.js';
import { MountainScenery } from './mountain-world.js';
import { Nametags, NAMETAG_LAYER } from './nametags.js';
import { FreewayTunnels, tunnelAt, tunnelNear } from './freeway-tunnels.js';

const COCKPIT_LAYER = 2;

const unit = new T.BoxGeometry(1,1,1);
const plane = new T.PlaneGeometry(1,1);
const carColors = [0x343842, 0x851522, 0xd5d7d7, 0x122034, 0x928779, 0x1f2124,
  0x244641, 0xd3d1cb, 0x66676b, 0x203d60, 0x983c25, 0x101316];
const calc = new T.Object3D();
const white = new T.Color(0xffffff);
const scratchColor = new T.Color();
const makeBasic = (color) => new T.MeshBasicMaterial({color});
const mixSeed = (n) => ((Math.sin(n * 78.233 + 12.9898) * 43758.5453) % 1 + 1) % 1;

function batch(geometry, material, capacity) {
  const out = new T.InstancedMesh(geometry, material, capacity);
  out.frustumCulled = false;
  out.count = 0;
  return out;
}

function boxAt(b, i, x, y, z, w, h, d, color, yaw=0) {
  calc.position.set(x,y,z);
  calc.rotation.set(0,yaw,0);
  calc.scale.set(w,h,d);
  calc.updateMatrix();
  b.setMatrixAt(i,calc.matrix);
  if (color !== undefined) b.setColorAt(i,scratchColor.set(color));
  b.count = Math.max(b.count,i+1);
}

function flush(mesh) {
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function makeGlow() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'rgba(255,255,255,1)');
  g.addColorStop(.24,'rgba(255,255,255,.38)');
  g.addColorStop(.60,'rgba(255,255,255,.08)');
  g.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0,0,64,64);
  return new T.CanvasTexture(c);
}

// A light cone: narrow and bright at the top, wide and faint at the ground.
function makeBeam() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  for (let y = 0; y < 128; y++) {
    const t = y/127;
    const half = 4+t*28;
    const g = ctx.createLinearGradient(32-half,0,32+half,0);
    const alpha = Math.pow(1-t,1.6)*.9+.04*(1-t);
    g.addColorStop(0,'rgba(255,255,255,0)');
    g.addColorStop(.5,'rgba(255,255,255,'+alpha.toFixed(3)+')');
    g.addColorStop(1,'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0,y,64,1);
  }
  return new T.CanvasTexture(c);
}

function backdrop(panorama) {
  panorama.wrapS=T.MirroredRepeatWrapping;
  // The panorama is already display-referred, like the asphalt shader.
  const mat = new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false, fog:false,
    uniforms:{skyTime:{value:0},panorama:{value:panorama},mountains:{value:0}},
    vertexShader:`
      varying vec3 direction;
      void main(){
        direction=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_Position.z=gl_Position.w;
      }
    `,
    fragmentShader:`
      varying vec3 direction;
      uniform float skyTime,mountains;
      uniform sampler2D panorama;
      float rand(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float skyNoise(vec2 p){
        vec2 cell=floor(p);
        vec2 f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(rand(cell),rand(cell+vec2(1.,0.)),f.x),
          mix(rand(cell+vec2(0.,1.)),rand(cell+vec2(1.,1.)),f.x),f.y);
      }
      void main(){
        vec3 ray=normalize(direction);
        float az=atan(ray.x,-ray.z);
        float altitude=asin(clamp(ray.y,-1.,1.));
        // Mirrored longitude repeats on the reverse hemisphere, away from
        // the forward field. Blend to the zenith outside the photo.
        vec2 uv=vec2(.5+az/3.14159265,.036+altitude*1.24);
        vec3 color=texture2D(panorama,uv).rgb;
        color=mix(color,vec3(.022,.043,.080),smoothstep(.65,.86,altitude));
        if(mountains>.5){
          // Mountain stage: two layers of ridgelines against the night sky.
          vec2 around=vec2(cos(az),sin(az));
          float farRidge=.028+.05*skyNoise(around*2.6+3.)+.022*skyNoise(around*9.+11.)+.007*skyNoise(around*31.);
          float nearRidge=.012+.07*skyNoise(around*1.7+21.)+.03*skyNoise(around*6.3+5.)+.01*skyNoise(around*24.+2.);
          // Moonlit snow on the higher peaks, streaked by gullies.
          float gullies=.55+.45*skyNoise(vec2(az*60.,ray.y*90.));
          float farSnow=smoothstep(.068,.088,farRidge)*step(farRidge-(farRidge-.062)*.7,ray.y)*gullies;
          vec3 farColor=mix(mix(vec3(.060,.064,.105),color,.38),vec3(.24,.27,.36),farSnow*.8);
          color=mix(color,farColor,1.-smoothstep(farRidge-.003,farRidge+.003,ray.y));
          color+=vec3(.05,.045,.08)*exp(-abs(ray.y-farRidge)*160.)*.5;
          float nearSnow=smoothstep(.078,.096,nearRidge)*step(nearRidge-(nearRidge-.072)*.6,ray.y)*gullies;
          vec3 nearColor=mix(vec3(.016,.019,.034),vec3(.17,.19,.26),nearSnow*.75);
          color=mix(color,nearColor,1.-smoothstep(nearRidge-.0025,nearRidge+.0025,ray.y));
          // Radio masts with blinking red lights on three summits.
          for(int i=0;i<3;i++){
            float at=-2.4+float(i)*2.1;
            vec2 spot=vec2(cos(at),sin(at));
            float summit=.012+.07*skyNoise(spot*1.7+21.)+.03*skyNoise(spot*6.3+5.)+.01*skyNoise(spot*24.+2.);
            float across=atan(sin(az-at),cos(az-at));
            float mast=step(abs(across),.0009)*step(summit-.003,ray.y)*step(ray.y,summit+.012);
            color=mix(color,vec3(.03,.035,.05),mast);
            float blink=step(.45,fract(skyTime*.55+float(i)*.37));
            color+=vec3(1.,.12,.1)*exp(-length(vec2(across,ray.y-summit-.013))*1100.)*blink*1.6;
          }
        }
        gl_FragColor=vec4(color,1.);
      }
    `
  });
  const m = new T.Mesh(new T.SphereGeometry(800,28,14),mat);
  m.frustumCulled = false;
  m.renderOrder = -100;
  return m;
}

function wetHighway() {
  const pavement=new T.TextureLoader().load(globalThis.NIGHTSHIFT_CABIN?.pavement ??
    new URL('./assets/pavement.webp',document.baseURI).href);
  pavement.wrapT=T.RepeatWrapping;
  pavement.anisotropy=8;
  const material = new T.ShaderMaterial({
    uniforms: { pavement:{value:pavement}, bridge:{value:1e5}, travel:{value:0}, player:{value:0}, beams:{value:1}, heading:{value:0}, lowDetail:{value:0}, highDetail:{value:0}, rainTime:{value:0}, tunnel:{value:new T.Vector2(1e5,1e5)} },
    vertexShader:`
      varying vec3 road;
      void main(){road=vec3((uv.x-.5)*22.7,0.,160.-uv.y*1050.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      uniform float travel,player,beams,heading,lowDetail,highDetail,rainTime,bridge;
      uniform vec2 tunnel;
      uniform sampler2D pavement;
      varying vec3 road;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
      float noise(vec2 p){
        vec2 cell=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(cell),hash(cell+vec2(1.,0.)),f.x),
          mix(hash(cell+vec2(0.,1.)),hash(cell+vec2(1.,1.)),f.x),f.y);
      }
      float line(float d,float w){
        float soft=clamp(fwidth(d),.015,.115);
        return 1.-smoothstep(max(0.,w-soft*.42),w+soft*.66,d);
      }
      void main(){
        float z=-road.z+travel;
        float x=road.x;
        float side=abs(x);
        vec3 base=texture2D(pavement,vec2(x/22.7+.5,z/48.)).rgb;
        if(lowDetail>.5){
          float ahead=max(0.,-road.z);
          float edge=1.-smoothstep(9.,10.25,side);
          float dash=1.-smoothstep(3.43,3.58,mod(z,13.2));
          float marks=line(abs(mod(x,3.65)-1.825),.064)*dash*(1.-step(7.25,side));
          marks+=line(abs(side-9.2),.085)*.85;
          vec3 c=base*mix(.73,.92,edge);
          float laneLight=1.-smoothstep(.9,2.8+ahead*.064,abs(x-player-heading*ahead));
          float beam=laneLight*smoothstep(2.,9.,ahead)*(1.-smoothstep(36.,110.,ahead))*beams;
          c+=vec3(.115,.151,.208)*beam;
          c=mix(c,vec3(.60,.64,.72),clamp(marks,0.,1.));
          c+=vec3(.25,.14,.029)*line(abs(side-9.51),.05);
          gl_FragColor=vec4(mix(c,vec3(.14,.165,.243),smoothstep(80.,435.,ahead)),1.);
          return;
        }

        // Inside a tunnel the road is dry and lit from the ceiling.
        float inside=smoothstep(tunnel.x-2.,tunnel.x+6.,-road.z)*(1.-smoothstep(tunnel.y-6.,tunnel.y+2.,-road.z));
        float wet=noise(vec2(x*1.33,z*.15))*(1.-inside*.75);
        float puddles=smoothstep(.34,.72,wet*.72+noise(vec2(x*.77,z*.047))*.28);
        float closeFade=1.-smoothstep(11.,64.,abs(road.z));
        float grit=base.r-.15;
        float edge=smoothstep(8.93,10.54,side);
        float repairs=noise(vec2(floor(x/3.65+.5),z*.053));
        float wheel=abs(abs(mod(x+1.825,3.65)-1.825)-.815);
        float polished=1.-smoothstep(.03,.41,wheel);
        vec3 c=base*(.76+repairs*.17-edge*.23);
        c*=mix(1.,.72,inside);
        // White broken stripes at ±1.825 and ±5.475.
        float dash=1.-smoothstep(3.43,3.58,mod(z,13.2));
        float marks=line(abs(mod(x,3.65)-1.825),.045)*dash*(1.-step(7.25,side));
        marks+=line(abs(side-9.2),.061)*.89*step(0.,x);
        c=mix(c,vec3(.54,.546,.55)+grit*.94,clamp(marks,0.,1.));
        c+=vec3(.52,.344,.062)*line(abs(x+9.2),.064);
        float reflectors=(1.-smoothstep(.045,.113,abs(mod(z,13.2)-5.1)))
          *line(abs(mod(x,3.65)-1.825),.059)*(1.-step(7.25,side));
        c+=vec3(.89,.88,.81)*reflectors*(1.-smoothstep(19.,99.,abs(road.z)));

        float lamps=abs(mod(z+24.,48.)-24.);
        float street=1./(1.+pow(abs(lamps*.12),2.)+pow(abs((side-8.7)*.26),2.))*(1.-inside);
        float film=(.18+.46*polished+.36*puddles)*(.34+.66*noise(vec2(x*4.,z*.11)))*(1.-inside);
        c+=vec3(.148,.121,.090)*street*(.45+3.7*base.r);
        // Reflect the lamp at the intersection of the viewing ray with
        // its virtual source below the asphalt. The streak follows the eye.
        float depth=max(.1,-road.z);
        float ratio=1.29/(6.45+1.29);
        float driver=player-.43;
        float station=mod(travel+depth/ratio+24.,48.)-24.;
        float grazing=pow(1.-1.29/sqrt(depth*depth+1.29*1.29),5.);
        float rough=.22+.78*(1.-film);
        float scatter=mix(clamp(base.g*4.2,.12,.93),.68,1.-closeFade);
        float offset=(grit*.98)*rough*closeFade;
        float highlight=0.;
        for(int i=0;i<2;i++){
          float source=mix(-9.25,9.25,float(i));
          float lateral=x-mix(driver,source,ratio)+offset;
          float d=lateral/(.063+depth*(.008+.009*rough));
          float longitudinal=station/(5.+depth*.53+rough*4.);
          float lobe=exp(-longitudinal*longitudinal);
          highlight+=lobe*(.74*exp(-d*d)+.26*exp(-.098*d*d));
        }
        c+=vec3(.68,.54,.39)*highlight*scatter*(.15+.76*film)*(.38+.62*grazing)*
             (1.-smoothstep(14.,74.,depth))*(1.-inside);
        vec3 skyTint=mix(vec3(.038,.058,.088),vec3(.124,.112,.116),smoothstep(-11.,9.,x));
        c+=skyTint*grazing*(.28+.72*film)*(1.-inside)*(1.-smoothstep(65.,200.,depth));
        float cell=mod(z,12.)-6.;
        float overhead=exp(-cell*cell/22.)*(exp(-pow(abs((side-4.2)*.38),2.))+.35);
        c+=inside*(vec3(.055,.06,.07)+vec3(.19,.168,.139)*overhead);
        if(highDetail>.5){
          vec2 drop=vec2(x,z)*1.25;
          vec2 dropCell=floor(drop);
          float age=fract(rainTime*.9+hash(dropCell));
          float ring=length(fract(drop)-.25-.5*vec2(hash(dropCell+3.),hash(dropCell+7.)))-age*.42;
          float ripple=exp(-ring*ring*900.)*(1.-age)*step(.45,hash(dropCell+11.));
          c+=vec3(.022,.027,.032)*ripple*puddles*(1.-smoothstep(6.,28.,abs(road.z)));
          c+=vec3(.05,.06,.085)*pow(film,3.)*exp(-max(0.,-road.z)*.01);
        }
        float ahead=max(0.,-road.z);
        float center=player+heading*ahead;
        float lateral=x-center;
        float spread=1.09+ahead*.079;
        float left=exp(-pow(abs((lateral+.83)/spread),2.));
        float right=exp(-pow(abs((lateral-.83)/(spread*1.17)),2.));
        float wash=smoothstep(2.1,7.5,ahead)*(1.-smoothstep(28.,92.,ahead));
        float spec=film*exp(-ahead*.016);
        float beamsOn=(left*.43+right*.57)*wash*beams;
        c+=vec3(.154,.168,.186)*beamsOn*(.40+base.r*3.62+spec*.6+marks*.87);
        float shade=1.-smoothstep(5.5,10.5,abs(-road.z-bridge));
        c*=1.-shade*.29;
        float horizon=1.-exp(-pow(abs(road.z)*.0045,1.3));
        vec3 haze=mix(vec3(.18,.213,.251),vec3(.232,.175,.187),street*.27);
        c=mix(c,haze,horizon);
        gl_FragColor=vec4(c,1.);
      }
    `
  });
  const road = new T.Mesh(new T.PlaneGeometry(22.7,1050,1,155),material);
  road.frustumCulled=false;
  return road;
}

const CHUNK=BLOCK;
const RAIN_BASE=48,RAIN_MAX=102;
function roadside(cash=false) {
  const surfaces=new Map();
  for(const kind of ['office','flats','depot','tower','canopy','palm','pylon','ridge0','ridge1']){
    const map=new T.CanvasTexture(landscape(kind));
    map.colorSpace=T.SRGBColorSpace;
    map.anisotropy=4;
    const solid=['office','flats','depot','tower'].includes(kind);
    surfaces.set(kind,{shape:solid?unit:plane,material:new T.MeshBasicMaterial({
      map,side:solid?T.FrontSide:T.DoubleSide,toneMapped:false,alphaTest:solid?0:.23,
    })});
  }
  const base=new T.PlaneGeometry(650,CHUNK+6);
  const ground=makeBasic(0x141c1d);
  const trimMaterial=new T.MeshBasicMaterial({toneMapped:false});
  return Array.from({length:7},()=>{
    const group=new T.Group();
    const pieces=new Map();
    for(const [kind,{shape,material}] of surfaces){
      const capacity=kind==='canopy'?92:kind.startsWith('ridge')||kind==='pylon'?2:30;
      const mesh=batch(shape,material,capacity);
      pieces.set(kind,mesh);
      group.add(mesh);
    }
    const trim=batch(unit,trimMaterial,140);
    const terrain=new T.Mesh(base,ground);
    terrain.rotation.x=-Math.PI/2;
    terrain.position.set(0,-.32,-CHUNK/2);
    group.add(terrain,trim);
    group.populate=index=>{
      if(group.block===index)return;
      group.block=index;
      trim.count=0;
      for(const mesh of pieces.values())mesh.count=0;
      for(const {kind,x,s,w,h,depth,yaw,tone} of buildBlock(index,cash)){
        const mesh=pieces.get(kind);
        const tree=kind==='canopy';
        boxAt(mesh,mesh.count,x,h*(tree?.426:.5)-.2,-s,w,h,depth,tone,yaw);
        if(tree)boxAt(mesh,mesh.count,x,h*.29,-s,w*.89,h*.74,depth,0x92979a,yaw+1.46);
        if(depth>1){
          boxAt(trim,trim.count,x,h-.22,-s,w+.4,.45,depth+.4,0x39424c,yaw);
          boxAt(trim,trim.count,x+w*.14,h+.43,-s,w*.33,1.4,depth*.45,0x242c36,yaw);
          if(h>28)boxAt(trim,trim.count,x+w*.14,h+1.22,-s,.28,.4,.28,0xf6482f);
          if(kind==='tower'){
            boxAt(trim,trim.count,x,h+1.38,-s,w*.79,2.21,depth*.76,0x313949,yaw);
            boxAt(trim,trim.count,x,h+2.53,-s,w*.8,.14,depth*.77,0xb8cce1,yaw);
          }
        }
      }
      group.bridge=crossing(index);
      if(group.bridge){
        const z=-CHUNK/2;
        const beam=(x,y,d,w,h,l,color)=>boxAt(trim,trim.count,x,y,z+d,w,h,l,color);
        beam(0,7.21,0,116,1.3,14,0x383b40);
        beam(0,6.57,0,116,.26,14.1,0x151a21);
        beam(0,7.92,0,116,.26,14.4,0x757270);
        for(const z0 of [6.88,-6.88])beam(0,8.46,z0,116,.85,.23,0x464849);
        for(const side of [-1,1]){
          for(let d=-5;d<7;d+=5){
            const x=side===1&&cash?48:15;
            beam(side*x,3.16,d,1.52,6.84,1.64,0x363638);
            beam(side*x,5.88,d,3.45,1.1,1.95,0x454549);
          }
          for(let n=1;n<=14;n++)beam(side*n*2.9,9.35,7,.067,1.27,.065,0x262934);
        }
        beam(0,9.87,7,86,.081,.09,0x282b33);
      }
      for(const mesh of [trim,...pieces.values()]){
        mesh.visible=mesh.count>0;
        if(mesh.visible)flush(mesh);
      }
    };
    return group;
  });
}

function generateEnvironment(renderer,sky) {
  const studio = new T.Scene();
  studio.background = new T.Color(0x141f2c);
  function strip(x,y,z,w,h,d,color,intensity) {
    const mat = makeBasic(color);
    mat.color.multiplyScalar(intensity);
    const m = new T.Mesh(unit,mat);
    m.scale.set(w,h,d);m.position.set(x,y,z);studio.add(m);
  }
  // Dark tarmac, sky dome, a lit horizon and broken office reflections.
  strip(0,-3,0,48,.1,48,0x11161b,.55);
  if(sky){
    // Reuse the exact horizon seen through the glass. PMREM filters linear
    // radiance for each roughness, so convert the display sky only here.
    const dome=sky.clone();
    dome.material=sky.material.clone();
    dome.material.uniforms.panorama.value=sky.material.uniforms.panorama.value;
    dome.material.fragmentShader=dome.material.fragmentShader.replace(
      'gl_FragColor=vec4(color,1.);',
      'gl_FragColor=vec4(1.65*pow(max(color,vec3(0.)),vec3(2.2)),1.);');
    studio.add(dome);
  }else strip(0,9,0,44,.1,44,0x6486ac,.78);
  for(const side of [-1,1]){
    strip(side*13,2,0,.05,3,44,0x71899b,.43);
    strip(side*12,-.9,0,.06,.22,44,0x65707c,.68);
    for(let j=0;j<19;j++){
      const k=mixSeed(j*74+side*17);
      strip(side*9,1+k*1.8,j*1.7-15,.04,.23+k*.56,.34+k,k>.48?0xffdaad:0xa6c9ef,.45+k*1.61);
    }
    strip(side*7,5,-2,.1,.31,7.5,0xffe3be,3.3);
    strip(side*4,4,8,1.18,.27,.22,0xfff1d6,4.4);
  }
  strip(0,1.9,-12,23,.78,.1,0xc3c8c9,.54);
  strip(0,1.1,12,25,.6,.09,0x88a2bf,.56);
  const generator = new T.PMREMGenerator(renderer);
  const target = generator.fromScene(studio,.032,.1,35);
  generator.dispose();
  studio.traverse(obj=>obj.material?.dispose());
  return target;
}

async function loadBody(loader, type) {
  const gltf = await loader.loadAsync(globalThis.NIGHTSHIFT_MODELS?.[type] || new URL('./assets/'+type+'.glb',document.baseURI).href);
  gltf.scene.updateMatrixWorld(true);
  const byMaterial = new Map();
  gltf.scene.traverse(object => {
    if(!object.isMesh) return;
    const list = byMaterial.get(object.material) || [];
    const geometry = object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
    for(const attr of Object.keys(geometry.attributes)) {
      if(attr!=='position' && attr!=='normal') geometry.deleteAttribute(attr);
    }
    if(!geometry.attributes.normal) geometry.computeVertexNormals();
    geometry.applyMatrix4(object.matrixWorld);
    list.push(geometry);
    byMaterial.set(object.material,list);
  });
  return [...byMaterial].map(([material,geometries])=>{
    const geometry=mergeGeometries(geometries);
    geometries.forEach(g=>g.dispose());
    material.envMapIntensity=material.name==='Glass'?1.14:.76;
    if(material.name==='Alloy' && !type.endsWith('-low')){
      const pos=geometry.attributes.position;
      const center=new Float32Array(pos.count*2);
      for(let i=0;i<pos.count;i++){
        const hub=rimCenter(type,pos.getX(i),pos.getY(i),pos.getZ(i));
        if(hub)center.set(hub,2*i);
      }
      geometry.setAttribute('axle',new T.BufferAttribute(center,2));
      geometry.setAttribute('travelMeters',new T.InstancedBufferAttribute(new Float32Array(MAX_TRAFFIC_COUNT),1));
      material.onBeforeCompile=rollingAlloy;
    }
    if(material.name==='Glass') {
      material.roughness=.115;
      material.metalness=.17;
      const pos=geometry.attributes.position;
      const shades=new Float32Array(3*pos.count);
      for(let i=0;i<pos.count;i++){
        const v=.4+T.MathUtils.smoothstep(pos.getY(i),.72,1.54);
        shades.set([.78*v,v,1.1*v],i*3);
      }
      geometry.setAttribute('color',new T.BufferAttribute(shades,3));
      material.vertexColors=true;
    }
    if(material.name==='Paint') {
      material.color.set(white);
      if(!type.endsWith('-low')) {
        const base=material;
        material=new T.MeshPhysicalMaterial({
          name:'Paint',color:white,metalness:.47,roughness:.246,
          clearcoat:1,clearcoatRoughness:.092,envMapIntensity:1.12,side:base.side,
        });
        base.dispose();
      }
    }
    // Bake ground occlusion on lower bodywork once per model, before instancing.
    if(['Paint','Alloy','Rubber','Trim'].includes(material.name)){
      const pos=geometry.attributes.position;
      const shades=new Float32Array(3*pos.count);
      for(let i=0;i<pos.count;i++){
        const height=pos.getY(i);
        const visibility=.28+.72*T.MathUtils.smoothstep(height,.075,.68);
        shades.fill(visibility,i*3,i*3+3);
      }
      geometry.setAttribute('color',new T.BufferAttribute(shades,3));
      material.vertexColors=true;
    }
    return {material,geometry};
  });
}

export class World {
  constructor(canvas, context, mirrorFrames) {
    this.canvas=canvas;
    this.renderer=new T.WebGLRenderer({canvas,context,antialias:false,powerPreference:'high-performance'});
    this.renderer.outputColorSpace=T.SRGBColorSpace;
    this.renderer.toneMapping=T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.11;
    this.mirrors=new SceneMirrors(this.renderer,mirrorFrames);
    this.scene=new T.Scene();
    this.scene.fog=new T.FogExp2(0x3e4c59,.0031);
    this.camera=new T.PerspectiveCamera(cockpitFov(0,0),1,.09,850);
    this.exteriorProjection=new T.Matrix4();
    this.camera.layers.enable(NAMETAG_LAYER);
    this.glassViewport=new T.Vector2();
    this.camera.rotation.order='YXZ';
    this.scene.add(this.camera);
    this.nametags=new Nametags(this.scene);
    this.skyReady=new Promise(resolve=>{
      const skyMap=new T.TextureLoader().load(globalThis.NIGHTSHIFT_CABIN?.sky ??
        new URL('./assets/foothills.png',document.baseURI).href,()=>resolve(true),undefined,()=>resolve(false));
      this.sky=backdrop(skyMap);
    });
    this.scene.add(this.sky);
    const ambient=new T.HemisphereLight(0xaac5ea,0x574f46,.96);
    const rim=new T.DirectionalLight(0xc3d8f0,.82);
    rim.position.set(-4,6,7);
    const warm=new T.DirectionalLight(0xffce9e,.56);
    warm.position.set(5,4,-3);
    // The roof shields the interior from these exterior key lights.
    this.scene.add(ambient,rim,warm);
    this.streetLights=[-1,1].flatMap(side=>[0,48,96].map(offset=>{
      const light=new T.PointLight(side===1?0xffe3bd:0xffedd5,84,34,2);
      this.scene.add(light);
      return {side,offset,light};
    }));
    this.headlights=new T.SpotLight(0xd9e6fa,470,76,Math.PI*.134,.89,2);
    this.exteriorLights={ambient,rim,warm};
    this.scene.add(this.headlights,this.headlights.target);
    this.glowTexture=makeGlow();
    const lampCount=36;
    this.lampPosts=batch(unit,makeBasic(0x4b5261),lampCount*2);
    this.lampBulbs=batch(unit,makeBasic(0xfff4de),lampCount);
    this.lampHalos=batch(plane,new T.MeshBasicMaterial({map:this.glowTexture,color:0xffdfb5,
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:.59}),lampCount);
    // High only: a soft cone of light falling through the rain under each lamp.
    this.lampBeams=batch(plane,new T.MeshBasicMaterial({map:makeBeam(),color:0xffdfb5,
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:.051,side:T.DoubleSide,fog:false}),lampCount);
    this.scene.add(this.lampPosts,this.lampBulbs,this.lampHalos,this.lampBeams);
    this.road=wetHighway();
    this.scene.add(this.road);
    this.freeway=new FreewayScenery(this.scene);
    this.tunnels=new FreewayTunnels(this.scene,this.glowTexture);
    this.cashScenery=new CashScenery(this.scene);
    this.mountainScenery=new MountainScenery(this.scene,this.glowTexture);
    this.mountainActive=false;
    this.roadsideSets=new Map();
    this.selectRoadside(false);

    const max=MAX_TRAFFIC_COUNT+1;
    this.shadows=batch(plane,new T.MeshBasicMaterial({color:0x02040a,map:new T.CanvasTexture(underbodyShadow()),
      depthWrite:false,transparent:true,opacity:.92}),max);
    this.lightFlares=batch(plane,new T.MeshBasicMaterial({map:this.glowTexture,
      depthWrite:false,transparent:true,blending:T.AdditiveBlending,opacity:.66}),max*3);
    this.reflections=batch(plane,new T.MeshBasicMaterial({map:new T.CanvasTexture(reflectedLight()),
      depthWrite:false,transparent:true,blending:T.AdditiveBlending,opacity:.48}),max*2);
    this.indicators=batch(unit, makeBasic(0xffffff),MAX_TRAFFIC_COUNT*5);
    this.scene.add(this.shadows,this.lightFlares,this.reflections,this.indicators);
    this.exteriorTransform=new T.Matrix4();
    this.target=new T.Vector3();
    this.cameraSteer=0;
    this.kick=0;
    this.dpr=Math.min(window.devicePixelRatio,1.35);
    this.maxDpr=this.dpr;
    this.frames=0;
    this.time=0;
    this.makeRain();
    this.resize();
  }

  async populate() {
    const loader=new GLTFLoader();
    const accent=getComputedStyle(this.canvas).getPropertyValue('--accent').trim();
    // Every vehicle and the cabin come in two builds: full detail, and a
    // "-low" model that Performance and Ultra Low draw at full resolution.
    const [bodies,simpleBodies,cockpit,simpleCockpit]=await Promise.all([
      Promise.all(TRAFFIC_MODELS.map(({name})=>loadBody(loader,name))),
      Promise.all(TRAFFIC_MODELS.map(({name})=>loadBody(loader,name+'-low'))),
      loadCockpit(loader,accent),
      loadCockpit(loader,accent,true),
    ]);
    const hasSky=await this.skyReady;
    this.environment=generateEnvironment(this.renderer,hasSky?this.sky:null);
    this.scene.environment=this.environment.texture;
    this.clearGlass=[.035,.075].map(opacity=>new T.MeshBasicMaterial({
      color:0x426583,opacity,transparent:true,depthWrite:false,side:T.DoubleSide,
    }));
    for(const cabin of [cockpit,simpleCockpit]) {
      cabin.interior.traverse(part=>part.layers.set(COCKPIT_LAYER));
      for(const pane of cabin.panes) pane.layers.set(GLASS_LAYER);
    }
    this.cockpits={full:cockpit,simple:simpleCockpit};
    const fleet=models=>models.map(parts=>parts.map(part=>{
      const mesh=batch(part.geometry,part.material,MAX_TRAFFIC_COUNT);
      this.scene.add(mesh);
      return mesh;
    }));
    this.fleetSets={full:fleet(bodies),simple:fleet(simpleBodies)};
    this.playerExterior=bodies[0].map(part=>{
      // The mirror body has its own instance data, independent of traffic.
      const geometry=part.geometry.attributes.axle?part.geometry.clone():part.geometry;
      const mesh=batch(geometry,part.material,1);
      mesh.layers.set(PLAYER_EXTERIOR_LAYER);
      this.scene.add(mesh);
      return mesh;
    });
    this.vehicleBatches=[...this.fleetSets.full.flat(),...this.fleetSets.simple.flat(),...this.playerExterior];
    this.applyDetail();
  }

  applyDetail() {
    if(!this.cockpits) return;
    const detail=this.simpleModels ? 'simple' : 'full';
    for(const [key,set] of Object.entries(this.fleetSets)) {
      for(const mesh of set.flat()) mesh.visible=key==='simple'||key===detail;
    }
    this.fleets=this.fleetSets[detail];
    const cabin=this.cockpits[detail];
    if(this.cockpit===cabin) return;
    if(this.cockpit) this.camera.remove(this.cockpit.interior);
    this.cockpit=cabin;
    this.camera.add(cabin.interior);
    this.sharpGlass=undefined;
    this.resizeGlass();
  }

  makeRain() {
    // High draws every drop; the other modes draw the first RAIN_BASE.
    const positions=new Float32Array(RAIN_MAX*6);
    this.rainCount=RAIN_BASE;
    this.rainSeeds=Array.from({length:RAIN_MAX},(_,i)=>[mixSeed(i+1),mixSeed(i+712),mixSeed(i+401)]);
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(positions,3));
    this.rain=new T.LineSegments(geometry,new T.LineBasicMaterial({color:0xabc5e6,transparent:true,
      depthWrite:false,opacity:.13}));
    this.rain.frustumCulled=false;
    this.scene.add(this.rain);
  }

  drawStreetLights(frame,distance,ramps) {
    const pieces=[this.lampPosts,this.lampBulbs,this.lampHalos,this.lampBeams];
    for(const mesh of pieces) mesh.count=0;
    const phase=distance%48;
    for(let j=-3;j<(this.ultra?11:15);j++) {
      const ahead=j*48-phase;
      if(tunnelAt(distance+ahead,10)) continue;
      for(const side of [-1,1]) {
        const bulbX=side*9.25;
        const poleX=freewayPoleX(side,ramps,distance+ahead);
        const post=frame.point(poleX,ahead);
        const arm=frame.point((poleX+bulbX)/2,ahead);
        const bulb=frame.point(bulbX,ahead);
        boxAt(this.lampPosts,this.lampPosts.count,post.x,3.3,post.z,.14,6.6,.15,undefined,post.yaw);
        boxAt(this.lampPosts,this.lampPosts.count,arm.x,6.52,arm.z,
          Math.abs(poleX-bulbX)+.12,.13,.15,undefined,arm.yaw);
        boxAt(this.lampBulbs,this.lampBulbs.count,bulb.x,6.45,bulb.z,.85,.12,.28,undefined,bulb.yaw);
        if(!this.ultra) boxAt(this.lampHalos,this.lampHalos.count,bulb.x,6.44,bulb.z+.035,4.25,3.15,1);
        if(this.high) boxAt(this.lampBeams,this.lampBeams.count,bulb.x,3.2,bulb.z,6.2,6.4,1,undefined,bulb.yaw);
      }
    }
    pieces.forEach(mesh=>{if(mesh.count) flush(mesh);});
  }

  // Swap the freeway scenery for the canyon stage and back.
  showMountain(on) {
    this.mountainActive=on;
    this.mountainScenery.visible=on;
    this.road.visible=!on;
    this.freeway.setVisible(!on);
    for(const mesh of [this.lampPosts,this.lampBulbs,this.lampHalos,this.lampBeams]) mesh.count=0;
    for(const {light} of this.streetLights) light.intensity=on?0:84;
    for(const group of this.roadside) group.visible=!on;
    this.sky.rotation.y=0;
    this.sky.material.uniforms.mountains.value=on?1:0;
    this.scene.fog.density=on?.0024:.0031;
    this.tunnels.setVisible(!on);
  }

  selectRoadside(cashRun) {
    if(this.cashRoadside===cashRun) return;
    if(this.roadside) this.scene.remove(...this.roadside);
    if(!this.roadsideSets.has(cashRun)) {
      this.roadsideSets.set(cashRun,roadside(cashRun));
    }
    this.roadside=this.roadsideSets.get(cashRun);
    this.cashRoadside=cashRun;
    this.scene.add(...this.roadside);
  }

  setQuality(quality) {
    if(this.quality===quality) return;
    this.quality=quality;
    this.ultra=quality==='ultra';
    // The lower modes save time by drawing simpler things, never by blurring:
    // every mode renders at least at the screen's native resolution.
    this.simpleModels=quality==='ultra' || quality==='performance';
    this.high=quality==='high';
    const limit={ultra:1,performance:1,balanced:1.25,high:1.75}[quality];
    // High supersamples: up to 1.5x the screen's pixels (adapt() trims it back
    // toward native if the frame rate drops).
    this.maxDpr=this.high ? Math.min(2,Math.max(1,window.devicePixelRatio)*1.5)
      : Math.min(window.devicePixelRatio,limit);
    this.road.material.uniforms.highDetail.value=Number(this.high);
    this.rainCount=this.high?RAIN_MAX:RAIN_BASE;
    this.rain.geometry.setDrawRange(0,this.rainCount*2);
    this.rain.material.opacity=this.high?.16:.13;
    this.lampBeams.visible=this.high;
    this.scene.environment=this.ultra?null:this.environment.texture;
    this.headlights.visible=!this.ultra;
    for(const {light} of this.streetLights) light.visible=!this.ultra;
    this.rain.visible=!this.ultra;
    this.road.material.uniforms.lowDetail.value=Number(this.ultra);
    this.applyDetail();
    this.dpr=this.maxDpr;
    this.frames=this.time=0;
    this.resize();
  }

  resize() {
    const w=this.canvas.clientWidth || window.innerWidth;
    const h=this.canvas.clientHeight || window.innerHeight;
    this.camera.aspect=w/h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w,h,false);
    if(this.cockpit) this.resizeGlass();
  }

  resizeGlass() {
    const {x:width,y:height}=this.renderer.getDrawingBufferSize(this.glassViewport);
    this.glassFrame?.dispose();
    this.glassFrame=new T.FramebufferTexture(width,height);
    this.glassFrame.minFilter=T.LinearFilter;
    this.glassFrame.magFilter=T.LinearFilter;
    this.cockpit.setReflectionSource(this.glassFrame,width,height);
  }

  renderCabin(sharp,scale) {
    const renderer=this.renderer,camera=this.camera;
    if(this.sharpGlass!==sharp) {
      this.sharpGlass=sharp;
      this.cockpit.panes.forEach((pane,i)=>{
        pane.material=sharp ? this.clearGlass[i===0?0:1] : this.cockpit.glazing[i];
      });
    }
    // The world cannot occlude the physical interior. Keep the cabin's
    // own depth for the gauges, wheel and the final glass pass.
    renderer.render(this.scene,camera);
    const layers=camera.layers.mask, clear=renderer.autoClear;
    const outside=this.scene?.environmentIntensity;
    this.exteriorProjection.copy(camera.projectionMatrix);
    try {
      renderer.autoClear=false;
      renderer.clearDepth();
      // The windshield and roof limit how much of the outdoor probe
      // reaches the leather. Restore the exterior level for the mirrors.
      if(outside!==undefined) this.scene.environmentIntensity=outside*.29;
      camera.layers.set(COCKPIT_LAYER);
      camera.projectionMatrix.elements[0]=2*scale/camera.aspect;
      camera.projectionMatrix.elements[5]=2*scale;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      if(sharp) camera.layers.enable(GLASS_LAYER);
      renderer.render(this.scene,camera);
      if(!sharp) {
        renderer.copyFramebufferToTexture(this.glassFrame);
        camera.layers.set(GLASS_LAYER);
        renderer.render(this.scene,camera);
      }
    } finally {
      if(outside!==undefined) this.scene.environmentIntensity=outside;
      renderer.autoClear=clear;
      camera.layers.mask=layers;
      camera.projectionMatrix.copy(this.exteriorProjection);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
  }

  onImpact(strength=1) { this.kick=Math.max(this.kick,.4*strength); }

  setVehicles(drive,demo,frame) {
    this.vehicleBatches.forEach(mesh=>{mesh.count=0;});
    [this.shadows,this.lightFlares,this.reflections,this.indicators].forEach(mesh=>{mesh.count=0;});
    this.addVehicle(drive.x,0,0,0,0xa8b6bf,true,0,false,-drive.heading,false,drive.distance);
    const tags=[];
    for(const car of drive.traffic) {
      const limit=this.ultra?380:460;
      if(car.s>limit || ((this.ultra || drive.runMode==='online') && car.s< -140)) continue;
      const demoOffset=demo ? -22:0;
      const point=frame.point(car.x,car.s+demoOffset);
      const kind=trafficModel(car);
      const paint=kind===SPORT_INDEX ? 0xf46013 : car.color ? Number('0x'+car.color.slice(1)) : carColors[car.i%carColors.length];
      this.addVehicle(point.x,point.z,car.vx,kind,paint,false,trafficBlinker(car),car.braking,point.yaw,car.isFriend,drive.distance+car.s);
      if(car.isFriend && !demo) tags.push({id:car.id,name:car.name,color:car.color,s:car.s,distance:car.distance,x:point.x,y:2.15,z:point.z});
    }
    this.nametags.update(tags);
    this.vehicleBatches.forEach(mesh=>{if(mesh.count) flush(mesh);});
    [this.shadows,this.lightFlares,this.reflections,this.indicators].forEach(mesh=>{if(mesh.count) flush(mesh);});
  }

  flare(x,y,z,w,h,color) {
    if(this.lightFlares.count<this.lightFlares.instanceMatrix.count)
      boxAt(this.lightFlares,this.lightFlares.count,x,y,z,w,h,1,color);
  }

  floorGlow(batchMesh,x,z,w,l,color,y,yaw=0) {
    const i=batchMesh.count;
    if(i>=batchMesh.instanceMatrix.count) return;
    calc.position.set(x,y,z);calc.rotation.set(-Math.PI/2,0,yaw);calc.scale.set(w,l,1);
    calc.updateMatrix();
    batchMesh.setMatrixAt(i,calc.matrix);
    if(color!==undefined) batchMesh.setColorAt(i,scratchColor.set(color));
    batchMesh.count++;
  }

  addVehicle(x,z,vx,kind,color,player,blinker=0,braking=false,roadYaw=0,friend=false,meters=0) {
    const fleet=player ? this.playerExterior :
      Math.abs(z)>(kind===SPORT_INDEX?88:55) ? this.fleetSets.simple[kind] : this.fleets[kind];
    const index=fleet[0].count;
    const steer=clamp(vx*.018,-.24,.24)-roadYaw;
    const scale=player || friend ? PLAYER_CAR_SCALE : 1;
    calc.position.set(x,.014,z);
    calc.rotation.set(0,-steer,steer*.13);
    calc.scale.setScalar(scale);
    calc.updateMatrix();
    if(player) this.exteriorTransform.copy(calc.matrix);
    for(const mesh of fleet) {
      mesh.setMatrixAt(index,calc.matrix);
      const travel=mesh.geometry.attributes.travelMeters;
      if(travel){
        travel.setX(index,meters/scale);
        travel.needsUpdate=true;
      }
      if(mesh.material.name==='Paint') mesh.setColorAt(index,scratchColor.set(color));
      mesh.count++;
    }
    const {deck,length,lamps}=TRAFFIC_MODELS[kind];
    const rear=length*scale;
    if(!player) this.floorGlow(this.shadows,x,z,3.22*TRAFFIC_MODELS[kind].width*scale,3.05*length*scale,undefined,.023,-steer);
    if(z> -155 && z<this.camera.position.z+3) {
      const tall=lamps==='upright';
      const y=(deck-(tall?.20:lamps==='quad'?.102:.115))*scale;
      const lightScale=braking ? 1.4 : 1;
      for(const side of [-1,1]) {
        const dx=side*(tall?.77:.63)*TRAFFIC_MODELS[kind].width*scale;
        const back=rear+.089*scale;
        const lx=x+dx*Math.cos(steer)-back*Math.sin(steer);
        const lz=z+dx*Math.sin(steer)+back*Math.cos(steer);
        if(braking && lamps==='quad') {
          for(const offset of [.47,.695]){
            const xLamp=side*offset;
            boxAt(this.indicators,this.indicators.count,
              x+xLamp*Math.cos(steer)-2.33*Math.sin(steer),offset<.5?.707:.726,
              z+xLamp*Math.sin(steer)+2.33*Math.cos(steer),
              .151,.043,.019,0xff3545,-steer);
          }
        }else if(braking) boxAt(this.indicators,this.indicators.count,lx,y,lz,
          (tall?.082:.242)*scale,(tall?.155:.043)*scale,.026,0xff3344,-steer);
        if(!this.ultra) {
          this.flare(lx,y,lz+.04,(tall?.54:.70)*scale*lightScale,
            (tall?.66:.43)*scale*lightScale,braking?0xff4653:0xff162b);
          if(!player) {
            // Intersect the eye-to-virtual-light ray with the road.
            const eye=this.camera.position;
            const ratio=DRIVER_HEIGHT/(DRIVER_HEIGHT+y);
            const dx=lx-eye.x,dz=lz-eye.z;
            const length=clamp(Math.hypot(dx,dz)*.43,2.1,18);
            this.floorGlow(this.reflections,eye.x+dx*ratio,eye.z+dz*ratio,
              1.23*scale*lightScale,length,braking?0xff5a41:0xff3225,.027,Math.atan2(dx,dz));
          }
        }
      }
      if(blinker) {
        const corner=blinker*.78*TRAFFIC_MODELS[kind].width*scale;
        const back=rear+.10;
        const lx=x+corner*Math.cos(steer)-back*Math.sin(steer);
        const lz=z+corner*Math.sin(steer)+back*Math.cos(steer);
        boxAt(this.indicators,this.indicators.count,lx,(deck-.095)*scale,lz,.20*scale,.062*scale,.045,0xffb62f,-steer);
        if(!this.ultra) this.flare(lx,(deck-.095)*scale,lz+.05,.95,.51,0xffa626);
      }
    }
  }

  draw(drive,options,dt,clock) {
    if(!this.fleets) return;
    const demo=options.mode==='menu';
    const fastest=drive.speed/MAX_SPEED;
    const steerTarget=demo ? 0 : clamp(drive.vx,-10,10);
    this.cameraSteer=options.snap ? steerTarget : ease(this.cameraSteer,steerTarget,7,dt);
    const heading=drive.heading;
    const cameraX=drive.x+DRIVER_SEAT_X*Math.cos(heading)-.30*Math.sin(heading);
    const targetFov=cockpitFov(fastest,options.driveMotion,options.motionScale);
    const position=this.camera.position;
    const snap=options.snap?1e4:5.6;
    position.x=ease(position.x,cameraX,options.snap?1e4:8,dt);
    position.y=ease(position.y,DRIVER_HEIGHT,snap,dt);
    position.z=ease(position.z,.30*Math.cos(heading)+DRIVER_SEAT_X*Math.sin(heading),snap,dt);
    this.kick=Math.max(0,this.kick-dt*1.25);
    const bumpX=Math.sin(clock*59)*this.kick*.19*options.motionScale;
    const bumpY=Math.cos(clock*47)*this.kick*.23*options.motionScale;
    this.target.set(position.x+22*Math.sin(options.viewHeading)+bumpX,
      position.y-22*DOWN_SLOPE+bumpY+options.driveMotion*.16,position.z-22*Math.cos(options.viewHeading));
    this.camera.lookAt(this.target);
    this.camera.rotateZ(-this.cameraSteer*.001 + this.kick*Math.sin(clock*52)*.027*options.motionScale);
    this.camera.fov=ease(this.camera.fov,targetFov,snap,dt);
    this.camera.updateProjectionMatrix();
    const {origin,scale}=driverFraming(this.camera.fov,this.camera.aspect,options.lookDown);
    this.camera.projectionMatrix.elements[9]=2*origin-1;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.cockpit.wheel.rotation.z=options.wheelAngle;
    const lampPhase=drive.distance%48;
    const onMountain=drive.runMode==='mountain' && !demo;
    const inTunnel=!onMountain && !demo && tunnelAt(drive.distance,-4);
    const portal=!onMountain && !demo && tunnelAt(drive.distance,12);
    const tunnelWeight=portal?T.MathUtils.smoothstep(Math.min(drive.distance-portal.start,portal.end-drive.distance),-12,12):0;
    this.cockpit.draw(drive,demo ? 850 : options.rpm,cabinExposure(drive.distance,drive.x,tunnelWeight,onMountain));
    this.exteriorLights.ambient.intensity=.70-tunnelWeight*.32;
    this.exteriorLights.rim.intensity=.53*(1-tunnelWeight);
    this.exteriorLights.warm.intensity=.25*(1-tunnelWeight);
    this.scene.environmentIntensity=1-tunnelWeight*.53;
    this.sky.position.copy(position);
    this.sky.material.uniforms.skyTime.value=clock;
    this.road.material.uniforms.rainTime.value=clock;

    const travel=drive.distance;
    const frame=routeFrame(travel);
    const ramps=drive.cashRun?cashRampsNear(travel):[];
    if(onMountain!==this.mountainActive) this.showMountain(onMountain);
    if(onMountain) {
      this.mountainScenery.update(frame,travel,clock);
      this.cashScenery.update(frame,travel,[]);
      this.sky.rotation.y=frame.heading;
      if(!this.ultra) {
        const sin=Math.sin(heading),cos=Math.cos(heading);
        this.headlights.position.set(drive.x+sin*1.8,.56,-cos*1.8);
        this.headlights.target.position.set(drive.x+sin*26,.12,-cos*26);
      }
    } else {
      this.selectRoadside(drive.cashRun);
      this.drawStreetLights(frame,travel,ramps);
      if(!this.ultra) {
        for(const {side,offset,light} of this.streetLights) {
          const ahead=offset-lampPhase;
          const lamp=frame.point(side*9.25,ahead);
          // Fade lamp influence at the ends of the recycled light grid.
          const weight=T.MathUtils.smoothstep(ahead,-48,-20)*(1-T.MathUtils.smoothstep(ahead,67,96));
          light.intensity=weight*(tunnelAt(travel+ahead,8)?0:84);
          light.position.set(lamp.x,6.28,lamp.z);
        }
        const headlightTarget=frame.point(drive.x+Math.tan(heading)*17,24);
        this.headlights.position.set(drive.x,.56,-1.8);
        this.headlights.target.position.set(headlightTarget.x,.12,headlightTarget.z);
      }
      this.road.material.uniforms.heading.value=Math.sin(heading)*.72;
      moveRoad(this.road,frame);
      this.freeway.update(frame,travel,ramps);
      this.tunnels.update(frame,travel);
      const tunnel=tunnelNear(travel);
      this.road.material.uniforms.tunnel.value.set(tunnel ? tunnel.start-travel : 1e5,tunnel ? tunnel.end-travel : 1e5);
      this.cashScenery.update(frame,travel,ramps);
      const loop=travel%CHUNK;
      const index=Math.floor(travel/CHUNK);
      this.road.material.uniforms.bridge.value=1e5;
      for(let i=0;i<this.roadside.length;i++) {
        const offset=((i-index)%this.roadside.length+this.roadside.length)%this.roadside.length;
        const group=this.roadside[i];
        group.visible=!this.ultra || offset<=4;
        if(!group.visible) continue;
        group.populate(index+offset-1);
        if(group.bridge && (offset-.5)*CHUNK-loop>-15)
          this.road.material.uniforms.bridge.value=(offset-.5)*CHUNK-loop;
        const center=frame.point(0,(offset-1)*CHUNK-loop+CHUNK/2);
        this.roadside[i].position.set(center.x+Math.sin(center.yaw)*CHUNK/2,0,center.z+Math.cos(center.yaw)*CHUNK/2);
        this.roadside[i].rotation.y=center.yaw;
      }
    }
    this.road.material.uniforms.travel.value=travel%10560;
    this.road.material.uniforms.player.value=drive.x;
    this.road.material.uniforms.beams.value=demo?.78:1.00;
    this.rain.visible=!this.ultra && !(inTunnel && tunnelAt(drive.distance,-20));
    if(this.rain.visible) {
      const attr=this.rain.geometry.attributes.position;
      for(let i=0;i<this.rainCount;i++) {
        const [sx,sy,sz]=this.rainSeeds[i];
        const ttl=(sy+clock*(demo?.17:.35+fastest*.4))%1;
        const x=(sx-.5)*37+drive.x+ttl*1.3;
        const y=(1-ttl)*9;
        const z=11-((sz+clock*(demo?.011:.12+fastest*.23))%1)*102;
        attr.setXYZ(2*i,x,y,z);
        attr.setXYZ(2*i+1,x+.11,y-.21,z+.55+fastest*.9);
      }
      attr.needsUpdate=true;
    }
    const sharp=this.ultra || drive.runMode==='online' || options.graphics==='performance';
    this.lightFlares.material.opacity=sharp?.31:.5;
    this.reflections.material.opacity=(sharp?.24:.42)*(1-.75*tunnelWeight);
    this.setVehicles(drive,demo,frame);
    this.renderCabin(sharp,scale);
    if(options.showMirrors && (options.mode==='playing' || options.mode==='paused')) {
      const mirrorRate=30;
      this.mirrors.draw(this.scene,this.exteriorTransform,clock,options.snap,mirrorRate);
    }
    if(options.mode==='playing' && dt>0) this.adapt(dt);
  }

  adapt(dt) {
    this.frames++;
    this.time+=dt;
    if(this.time<2.4) return;
    const fps=this.frames/this.time;
    // Adaptive resolution only trims supersampling; it never drops below native.
    const floor=Math.min(1,this.maxDpr);
    if(fps<47 && this.dpr>floor) {
      this.dpr=Math.max(floor,this.dpr-.14);
      this.resize();
    } else if(fps>58 && this.dpr<this.maxDpr) {
      this.dpr=Math.min(this.maxDpr,this.dpr+.035);
      this.resize();
    }
    this.frames=0;this.time=0;
  }
}
