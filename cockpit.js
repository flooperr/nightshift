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
        float low=1.-smoothstep(0.,.10,glass.y);
        float side=smoothstep(.70,1.,across);
        float edge=max(max(side,high),low*.7);
        float corner=side*max(smoothstep(.45,1.,abs(fromCenter.y)*2.),high);
        float visor=smoothstep(.84,.90,glass.y);
        float wash=exp(-pow(abs((glass.y-.34+.12*across)*9.),2.))*pow(across,2.8)*lamp;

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
        vec3 paneColor=mix(vec3(.03,.09,.10),vec3(.83,.59,.32),wash*.38);
        if(sidePane) tint=.07+.08*side+.044*wash;
        vec3 tone=mix(refracted,paneColor,tint);
        if(!sidePane) tone=mix(tone,vec3(.012,.016,.024),visor*.49);

        // Veiling glare from the dash and the blue light guide along the base.
        float dashGlare=exp(-pow(abs((glass.y-.05)*11.),2.));
        float accentLine=exp(-pow(abs((glass.y-.075-.02*across*across)*60.),2.))*(1.-smoothstep(.2,1.,across));
        tone+=vec3(.023,.025,.029)*dashGlare*.5+vec3(.09,.30,.68)*accentLine*.075;

        // Dust and wiper arcs catch passing streetlights near the frame.
        float dust=smoothstep(.55,.9,noise(glass*vec2(90.,60.)))*edge;
        vec2 wiperPivot=vec2(.30,-.15);
        float arc=abs(length((glass-wiperPivot)*vec2(1.,1.4))-.62);
        float wiper=exp(-arc*arc*9000.)*smoothstep(.0,.25,glass.y)*(1.-smoothstep(.45,.75,glass.y));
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
// plain carbon and fewer local lights.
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
        name:old.name,color:old.color,map:weave,roughness:.38,metalness:.2,vertexColors:old.vertexColors,
      }) : new T.MeshPhysicalMaterial({
        name:old.name,color:old.color,map:weave,roughness:.38,metalness:.2,vertexColors:old.vertexColors,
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
      if(!part.isMesh || !/leather|microfiber/i.test(material.name) || material.bumpMap) return;
      material.bumpMap=grain;
      material.bumpScale=.000062;
      material.roughnessMap=null;
      material.needsUpdate=true;
    });
  }
  // Project both Cycles lighting states onto the matching fixed geometry.
  // Inverse view-space rays stay aligned during look-down, FOV changes and
  // resize. Glass, screens and the turning wheel use their own shading.
  const mixLight={value:0};
  const shell=interior.getObjectByName('CabinShell');
  if(!simple) {
    const maps=await Promise.all(['fascia','fasciaLamp'].map(async key=>{
      const tex=await new T.TextureLoader().loadAsync(globalThis.NIGHTSHIFT_CABIN?.[key]??
        new URL('./assets/'+key+'.webp',document.baseURI).href);
      tex.colorSpace=T.SRGBColorSpace;
      tex.anisotropy=4;
      return tex;
    }));
    shell.traverse(obj=>{
      if(!obj.isMesh||panes.includes(obj))return;
      const material=obj.material=obj.material.clone();
      material.customProgramCacheKey=()=> 'nightshift-cabin-indirect-v1';
      material.onBeforeCompile=shader=>{
        shader.uniforms.diffuseSky={value:maps[0]};
        shader.uniforms.diffuseLamp={value:maps[1]};
        shader.uniforms.lampMix=mixLight;
        shader.fragmentShader=`
          uniform sampler2D diffuseSky,diffuseLamp;
          uniform float lampMix;
        `+shader.fragmentShader.replace('#include <colorspace_fragment>',`
          vec2 slope=-vViewPosition.xy/max(vViewPosition.z,.01);
          vec2 atUV=(slope+vec2(1.8,1.68))/vec2(3.6,2.16);
          vec4 blue=texture2D(diffuseSky,atUV);
          vec4 lit=texture2D(diffuseLamp,atUV);
          vec3 indirect=mix(blue.rgb,lit.rgb,lampMix);
          // Retain moving highlights and leather relief from the live BRDF.
          float facing=abs(dot(normal,normalize(vViewPosition)));
          vec3 detail=gl_FragColor.rgb;
          vec3 composite=.86*indirect+detail*(.17+.14*(1.-facing));
          gl_FragColor.rgb=mix(detail,composite,smoothstep(.4,.98,blue.a));
          #include <colorspace_fragment>
        `);
      };
    });
  }
  interior.traverse(part=>{
    if(!part.isMesh||panes.includes(part))return;
    const m=part.material;
    if(m.name==='Ambient light'||m.name==='Ambient accent'){
      m.emissiveIntensity=m.name==='Ambient light'?2.4:1.15;
    }
    // The headliner occludes the sky. The outdoor reflection probe is
    // strongest on the turned metal around the wheel.
    m.envMapIntensity=/Chrome|aluminum/.test(m.name)?.65:.29;
    if(m.name==='Carbon fiber')m.clearcoatRoughness=.29;
  });
  const skyLight=new T.HemisphereLight(0xabcaff,0x463662,.47);
  interior.add(skyLight);
  const cabinLights=[
    [0xcee1ff,.11,1.55,-.36,.074,-.68],
    [0x377bff,.048,.54,-.21,-.417,-.903],
    [0x527cff,.048,.68,.238,-.529,-.749],
    [0x5835ff,.11,.8,-.19,-.747,-.966],
    [0x462aff,.085,.84,.873,-.762,-.88],
    [0x2546ff,.053,.63,-.67,-.52,-.769],
  ];
  for(const [color,power,reach,x,y,z] of simple?cabinLights.slice(0,2):cabinLights){
    const light=new T.PointLight(color,power,reach,2);
    light.position.set(x,y,z);
    interior.add(light);
  }
  const passingLight=new T.PointLight(0xffc990,0,2.4,2);
  interior.add(passingLight);

  function mount(name,canvas,width,height) {
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    map.anisotropy=4;
    const material=new T.MeshBasicMaterial({map,toneMapped:false});
    material.color.setScalar(.78);
    const screen=new T.Mesh(new T.PlaneGeometry(width,height),material);
    interior.getObjectByName(name).add(screen);
    return map;
  }

  const driverMap=mount('DriverDisplay',display.driverCanvas,.380,.157);
  const consoleMap=mount('ConsoleDisplay',display.consoleCanvas,.277,.307);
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
    draw(drive,rpm,exposure) {
      const {light,sweep,side}=exposure;
      mixLight.value=light;
      for(const material of glazing) material.uniforms.lamp.value=light;
      passingLight.position.set(-.35+side*.43+.41*sweep,.19,-1.11+.77*sweep);
      passingLight.intensity=light*.57;
      const {clusterChanged,consoleChanged}=display.update(drive,rpm);
      if(clusterChanged) driverMap.needsUpdate=true;
      if(consoleChanged) consoleMap.needsUpdate=true;
    },
  };
}
