import * as T from './vendor/three.module.min.js';
import { COCKPIT_PULLBACK } from './cockpit-camera.js';
import { createCockpitDisplays } from './cockpit-displays.js';

export const GLASS_LAYER = 3;

function glazingMaterial(sidePane) {
  return new T.ShaderMaterial({
    side:T.DoubleSide,depthWrite:false,toneMapped:false,
    uniforms:{
      lamp:{value:0},streetView:{value:null},pixelSize:{value:new T.Vector2()},
      sidePane:{value:sidePane},
    },
    vertexShader:`
      varying vec2 glass;
      varying vec3 paneNormal;
      void main(){
        glass=uv;
        paneNormal=normalize(normalMatrix*normal);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:`
      varying vec2 glass;
      varying vec3 paneNormal;
      uniform float lamp;
      uniform sampler2D streetView;
      uniform vec2 pixelSize;
      uniform bool sidePane;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
      }
      vec3 sampleView(vec2 offset){
        return texture2D(streetView,clamp((gl_FragCoord.xy+offset)*pixelSize,vec2(.001),vec2(.999))).rgb;
      }
      void main(){
        // The middle of the screen stays optically perfect. Only the outer band
        // bends, fringes and tints, so the glass reads without hiding traffic.
        vec2 fromCenter=glass-.5;
        float across=abs(fromCenter.x)*2.;
        float high=smoothstep(.80,1.,glass.y);
        float low=smoothstep(.10,0.,glass.y);
        float side=smoothstep(.70,1.,across);
        float edge=max(max(side,high),low*.7);
        float corner=side*max(smoothstep(.45,1.,abs(fromCenter.y)*2.),high);
        float visor=smoothstep(.84,.90,glass.y);
        float wash=exp(-pow((glass.y-.34+.12*across)*9.,2.))*pow(across,2.8)*lamp;

        vec2 drops=glass*vec2(104.,45.);
        vec2 tile=floor(drops);
        vec2 wet=fract(drops)-vec2(.22+.54*hash(tile),.18+.55*hash(tile+9.));
        float drop=(1.-smoothstep(.03,.17,length(wet*vec2(1.,.47))))
          *step(.921,hash(tile+3.))*max(side,high);

        // Barrel-style lensing toward the frame, strongest in the corners,
        // with a gentle ripple like real laminated glass.
        vec2 outward=normalize(fromCenter*vec2(1.,.6)+1e-4);
        float strength=edge*edge*5.+corner*9.;
        if(sidePane) strength=2.+6.*smoothstep(.4,1.,across);
        vec2 ripple=vec2(noise(glass*vec2(7.,5.)),noise(glass*vec2(5.,7.)+11.))-.5;
        vec2 bend=outward*strength+ripple*edge*3.+wet*(drop*2.);

        // Chromatic fringe only where the glass bends.
        float fringe=(edge*edge*1.6+corner*2.4)*(sidePane?.6:1.);
        vec3 refracted=vec3(sampleView(bend+outward*fringe).r,
                            sampleView(bend).g,
                            sampleView(bend-outward*fringe).b);

        // Laminated glass looks green-blue at its edges; a dark sun strip runs
        // across the top; a very faint tint everywhere tells the eye it is there.
        float tint=.022+.06*edge+.05*corner+.051*wash;
        vec3 paneColor=mix(vec3(.03,.09,.10),vec3(.34,.59,.73),wash*.38);
        if(sidePane) tint=.07+.08*side+.044*wash;
        vec3 tone=mix(refracted,paneColor,tint);
        if(!sidePane) tone=mix(tone,vec3(.012,.016,.024),visor*.78);

        // Veiling glare from the dash and the red accent strip along the base.
        float dashGlare=exp(-pow((glass.y-.05)*11.,2.));
        float accentLine=exp(-pow((glass.y-.075-.02*across*across)*60.,2.))*smoothstep(1.,.2,across);
        tone+=vec3(.045,.05,.06)*dashGlare*.5+vec3(.55,.05,.03)*accentLine*.09;

        // Dust and wiper arcs catch passing streetlights near the frame.
        float dust=smoothstep(.55,.9,noise(glass*vec2(90.,60.)))*edge;
        vec2 wiperPivot=vec2(.30,-.15);
        float arc=abs(length((glass-wiperPivot)*vec2(1.,1.4))-.62);
        float wiper=exp(-arc*arc*9000.)*smoothstep(.0,.25,glass.y)*smoothstep(.75,.45,glass.y);
        tone+=vec3(.55,.70,.85)*(dust*.05+wiper*.05)*(.25+.75*lamp);

        // Specular streak and droplets.
        float streak=exp(-pow((glass.y-.62+.35*fromCenter.x)*18.,2.))*smoothstep(.15,.9,across);
        tone+=vec3(.16,.53,.61)*(.14*drop)+vec3(.6,.75,.9)*streak*.025*(.4+.6*lamp);
        if(sidePane) tone+=vec3(.07,.20,.28)*pow(side,3.)*.09;
        gl_FragColor=vec4(tone,1.0);
      }
    `,
  });
}

// A 2x2 twill weave, tiled across the cube-projected UVs from build_cockpit.py.
function carbonWeave() {
  const size=128, cell=8;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  for(let row=0;row<size/cell;row++) for(let col=0;col<size/cell;col++) {
    const across=(Math.floor((col+row)/2)%2)===0;
    const shade=ctx.createLinearGradient(col*cell,row*cell,
      across?(col+1)*cell:col*cell,across?row*cell:(row+1)*cell);
    shade.addColorStop(0,'#3a3c41');
    shade.addColorStop(.5,across?'#7d828b':'#5d6169');
    shade.addColorStop(1,'#3a3c41');
    ctx.fillStyle=shade;
    ctx.fillRect(col*cell,row*cell,cell,cell);
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.repeat.set(3,3);
  map.anisotropy=8;
  return map;
}

// Fine pebbled grain for the nappa and dash leather: used as a bump map and a
// very slight color variation, on the cube-projected UVs.
function leatherGrain() {
  const size=256;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  let seed=7;
  const random=()=>((seed=(seed*16807)%2147483647)/2147483647);
  ctx.fillStyle='#8c8c8c';
  ctx.fillRect(0,0,size,size);
  // Overlapping soft pebbles, drawn wrapped so the tile repeats seamlessly.
  for(let i=0;i<2200;i++) {
    const x=random()*size, y=random()*size, r=2.5+random()*3.5;
    for(const ox of [-size,0,size]) for(const oy of [-size,0,size]) {
      const cx=x+ox, cy=y+oy;
      if(cx<-r||cx>size+r||cy<-r||cy>size+r) continue;
      const pebble=ctx.createRadialGradient(cx,cy,0,cx,cy,r);
      pebble.addColorStop(0,'rgba(235,235,235,.55)');
      pebble.addColorStop(.7,'rgba(160,160,160,.25)');
      pebble.addColorStop(1,'rgba(60,60,60,.35)');
      ctx.fillStyle=pebble;
      ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fill();
    }
  }
  const map=new T.CanvasTexture(canvas);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.repeat.set(5,5);
  map.anisotropy=8;
  return map;
}

// simple: the Performance and Ultra Low cabin. Same layout, lighter mesh,
// plain (not clear-coated) carbon and one cabin light instead of three.
export async function loadCockpit(loader,accent,simple=false) {
  const name=simple?'cockpit-low':'cockpit';
  const source=globalThis.NIGHTSHIFT_MODELS?.[name] ?? new URL('./assets/'+name+'.glb',document.baseURI).href;
  const {scene:interior}=await loader.loadAsync(source);
  interior.position.z=-COCKPIT_PULLBACK;
  const display=createCockpitDisplays(accent);
  const oldMaterials=new Set();
  const panes=['WindshieldGlass','LeftDoorGlass','RightDoorGlass'].map(name=>{
    const pane=interior.getObjectByName(name);
    oldMaterials.add(pane.material);
    pane.material=glazingMaterial(name!=='WindshieldGlass');
    return pane;
  });
  const glazing=panes.map(pane=>pane.material);
  for(const material of oldMaterials) material.dispose();
  const weave=carbonWeave();
  const carbon=new Map();
  interior.traverse(part=>{
    if(!part.isMesh || part.material.name!=='Carbon fiber') return;
    if(!carbon.has(part.material)) {
      const old=part.material;
      carbon.set(old,simple ? new T.MeshStandardMaterial({
        name:old.name,color:old.color,map:weave,roughness:.42,metalness:.2,
      }) : new T.MeshPhysicalMaterial({
        name:old.name,color:old.color,map:weave,roughness:.42,metalness:.2,
        clearcoat:1,clearcoatRoughness:.12,
      }));
      old.dispose();
    }
    part.material=carbon.get(part.material);
  });
  if(!simple) {
    const grain=leatherGrain();
    interior.traverse(part=>{
      const material=part.material;
      if(!part.isMesh || !/leather/i.test(material.name) || material.bumpMap) return;
      material.bumpMap=grain;
      material.bumpScale=.6;
      material.roughnessMap=grain;
      material.needsUpdate=true;
    });
  }
  // Soft key light at head height (kept below the roof so the headliner stays
  // dark), then the glow the ambient line, the screens and the footwell
  // lighting would throw onto the dash, wheel and doors.
  const cabinLights=[
    {light:new T.PointLight(0xf2eee6,.40,1.9,2),position:[-.15,-.04,-.45]},
    {light:new T.PointLight(0x4fd2ff,.20,1.1,2),position:[.10,-.44,-.82]},
    {light:new T.PointLight(0xa9c8ff,.16,.9,2),position:[.47,-.42,-.78]},
    {light:new T.PointLight(0x8f63ff,.14,1.2,2),position:[-.10,-.78,-.62]},
  ];
  for(const {light,position} of simple?cabinLights.slice(0,1):cabinLights) {
    light.position.set(...position);
    interior.add(light);
  }
  const passingLight=new T.PointLight(0xc4edff,0,1.85,2);
  passingLight.position.set(.12,.44,-.39);
  interior.add(passingLight);

  function mount(name,canvas,width,height) {
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    map.anisotropy=4;
    const material=new T.MeshBasicMaterial({map,toneMapped:false});
    const screen=new T.Mesh(new T.PlaneGeometry(width,height),material);
    interior.getObjectByName(name).add(screen);
    return map;
  }

  const driverMap=mount('DriverDisplay',display.driverCanvas,.380,.157);
  const consoleMap=mount('ConsoleDisplay',display.consoleCanvas,.224,.320);
  return {
    interior,
    panes,
    glazing,
    setReflectionSource(texture,width,height) {
      for(const material of glazing) {
        material.uniforms.streetView.value=texture;
        material.uniforms.pixelSize.value.set(1/width,1/height);
      }
    },
    wheel:interior.getObjectByName('SteeringWheel'),
    draw(drive,rpm,streetLight) {
      for(const material of glazing) material.uniforms.lamp.value=streetLight;
      passingLight.intensity=.21*streetLight;
      const {clusterChanged,consoleChanged}=display.update(drive,rpm);
      if(clusterChanged) driverMap.needsUpdate=true;
      if(consoleChanged) consoleMap.needsUpdate=true;
    },
  };
}
