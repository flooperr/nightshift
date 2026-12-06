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
      void main(){
        float across=abs(glass.x-.5)*2.;
        float edges=smoothstep(.65,1.,across);
        float visor=smoothstep(.86,1.,glass.y);
        float wash=exp(-pow((glass.y-.34+.12*across)*9.,2.))*pow(across,2.8)*lamp;
        float reflection=exp(-pow((glass.y-.112-.037*across)*25.,2.))*smoothstep(.39,.97,across);
        vec2 drops=glass*vec2(104.,45.);
        vec2 tile=floor(drops);
        vec2 wet=fract(drops)-vec2(.22+.54*hash(tile),.18+.55*hash(tile+9.));
        float drop=(1.-smoothstep(.03,.17,length(wet*vec2(1.,.47))))
          *step(.921,hash(tile+3.))*max(edges,smoothstep(.77,1.,glass.y));
        vec3 normal=normalize(paneNormal);
        float rim=smoothstep(.54,.97,across);
        vec2 bend=(normal.xy+vec2(glass.x-.5,(glass.y-.5)*.56))
          *mix(.45,2.25,max(rim,visor));
        if(sidePane) bend*=1.28;
        bend+=wet*(drop*2.0);
        vec2 coord=clamp((gl_FragCoord.xy+bend)*pixelSize,vec2(.001),vec2(.999));
        vec3 refracted=texture2D(streetView,coord).rgb;
        float tint=.013+.037*edges+.073*visor+.051*wash;
        if(sidePane) tint=.062+.08*rim+.044*wash;
        vec3 paneColor=mix(vec3(.04,.10,.14),vec3(.34,.59,.73),wash*.38);
        vec3 tone=mix(refracted,paneColor,tint);
        tone+=vec3(.16,.53,.61)*(.042*reflection+.14*drop);
        if(sidePane) tone+=vec3(.07,.20,.28)*pow(rim,3.)*.09;
        gl_FragColor=vec4(tone,1.0);
      }
    `,
  });
}

export async function loadCockpit(loader,accent) {
  const source=globalThis.NIGHTSHIFT_MODELS?.cockpit ?? new URL('./assets/cockpit.glb',document.baseURI).href;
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
  const cabinLights=[
    {light:new T.PointLight(0x5dcefa,.10,1.34,2),position:[-.57,-.425,-.79]},
    {light:new T.PointLight(0x8e84e8,.09,1.42,2),position:[.43,-.445,-.79]},
  ];
  for(const {light,position} of cabinLights) {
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

  const driverMap=mount('DriverDisplay',display.driverCanvas,.397,.163);
  const consoleMap=mount('ConsoleDisplay',display.consoleCanvas,.271,.395);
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
