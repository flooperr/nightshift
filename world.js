import * as T from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
import { clamp, ease, trafficBlinker, MAX_TRAFFIC_COUNT, MAX_SPEED, PLAYER_CAR_SCALE } from './driving.js';
import { SceneMirrors, PLAYER_EXTERIOR_LAYER } from './scene-mirrors.js';
import { cockpitFov, DRIVER_SEAT_X } from './cockpit-camera.js';
import { TRAFFIC_MODELS, trafficModel } from './traffic-visuals.js';
import { GLASS_LAYER, loadCockpit } from './cockpit.js';
import { routeFrame } from './route.js';
import { FreewayScenery, moveRoad } from './freeway-world.js';
import { cashRampsNear, freewayPoleX } from './cash-run.js';
import { CashScenery } from './cash-scenery.js';
import { MountainScenery } from './mountain-world.js';
import { Nametags, NAMETAG_LAYER } from './nametags.js';
import { FreewayTunnels, tunnelAt, tunnelNear, TUNNEL_LIGHT_SPACING } from './freeway-tunnels.js';

const COCKPIT_LAYER = 2;

const unit = new T.BoxGeometry(1,1,1);
const plane = new T.PlaneGeometry(1,1);
const carColors = [0x526989, 0x773343, 0x8c9499, 0x28495e, 0x655a48, 0x304344,
  0x365e50, 0x514872, 0x786e75, 0x395077, 0x7a5247, 0x5b6642];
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

function backdrop() {
  const mat = new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false, fog:false,
    uniforms:{skyTime:{value:0},detail:{value:1},mountains:{value:0}},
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
      uniform float skyTime,detail,mountains;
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
        float y=max(ray.y,0.);
        float az=atan(ray.x,-ray.z);
        vec3 color=mix(vec3(.188,.202,.334),vec3(.024,.044,.101),smoothstep(0.,.32,y));
        color=mix(color,vec3(.014,.022,.056),smoothstep(.30,.80,y));
        float city=exp(-abs(ray.y-.012)*21.)*pow(max(0.,dot(normalize(vec3(.14,0.,-1.)),ray)),6.);
        color+=vec3(.089,.058,.137)*city;

        vec2 field=vec2(az*132.,ray.y*98.);
        vec2 id=floor(field);
        vec2 point=vec2(.13+.74*rand(id+6.),.13+.74*rand(id+2.));
        float star=(1.-smoothstep(.046,.20,length(fract(field)-point)))*step(.947,rand(id));
        float flicker=.78+.22*sin(skyTime*.55+rand(id+14.)*6.283);
        color+=mix(vec3(.45,.65,.94),vec3(1.,.78,.59),rand(id+9.))*star*flicker*smoothstep(.045,.29,y);
        vec2 fine=vec2(az*224.,ray.y*188.);
        float grains=step(.982,rand(floor(fine)))*(1.-smoothstep(.038,.15,length(fract(fine)-.5)));
        float dust=exp(-pow((y-(.32-.13*az))*6.8,2.));
        color+=vec3(.25,.19,.34)*(grains*.82+dust*.10)*smoothstep(.025,.25,y);
        float sweep=sin(az*5.6+skyTime*.12)*.057+sin(az*13.7-skyTime*.065)*.024;
        float ribbon=ray.y-(.24+sweep);
        float curtain=pow(.52+.48*sin(az*62.+sin(az*12.)*4.+skyTime*.07),2.);
        float veil=exp(-abs(ribbon)*24.)*smoothstep(-.80,.35,cos(az*2.7+.4));
        color+=mix(vec3(.11,.035,.184),vec3(.022,.181,.215),smoothstep(-.18,.49,az))
          *veil*(.51+.49*curtain);
        if(detail>.5){
          float echo=exp(-abs(ribbon-.071-.015*sin(az*21.))*37.);
          color+=vec3(.034,.091,.137)*echo*curtain*smoothstep(-.9,.11,cos(az*3.7-.3));
          vec2 wind=vec2(az*13.+skyTime*.022,y*43.);
          float cloud=skyNoise(wind)*.61+skyNoise(wind*2.08+7.)*.26+skyNoise(wind*4.12-8.)*.13;
          float shelf=exp(-pow((y-.105)*8.6,2.))*smoothstep(.18,.63,cloud);
          color=mix(color,vec3(.060,.073,.118),shelf*.68);
          color+=mix(vec3(.118,.049,.125),vec3(.037,.098,.154),smoothstep(-.3,.7,az))
            *shelf*(1.-smoothstep(.08,.26,y))*.55;
        }
        if(detail>1.5){
          // High only: a second, finer star field and a distant city skyline
          // on the horizon with lit windows, rooftop beacons and city haze.
          vec2 tiny=vec2(az*410.,ray.y*360.);
          float twinkle=.6+.4*sin(skyTime*1.3+rand(floor(tiny)+3.)*40.);
          color+=vec3(.55,.62,.80)*step(.991,rand(floor(tiny)))
            *(1.-smoothstep(.05,.22,length(fract(tiny)-.5)))*twinkle*smoothstep(.06,.3,y)*.7;
          color+=vec3(.105,.062,.13)*exp(-y*26.)*.55;
          if(mountains<.5) for(int layer=0;layer<2;layer++){
            float l=float(layer);
            float width=90.+l*70.;
            float col=floor(az*width+l*31.);
            float cluster=.45+.55*smoothstep(-1.3,.5,cos(az*1.4-.25+l*.8));
            float top=(.010+.050*pow(rand(vec2(col,3.+l)),2.4)*cluster)*(1.-l*.42);
            float inside=step(ray.y,top)*step(-.01,ray.y);
            vec2 win=vec2(az*width*9.,ray.y*(820.-l*260.));
            vec2 cell=floor(win);
            float lit=step(.74,rand(cell+col*7.))*step(.28,fract(win.x))*step(.32,fract(win.y));
            vec3 warm=mix(vec3(.95,.70,.45),vec3(.55,.75,1.),rand(cell+1.));
            vec3 body=mix(vec3(.028,.032,.058),vec3(.075,.070,.11),l);
            vec3 tower=body+warm*lit*(.30-l*.12)*smoothstep(.002,.008,top-ray.y);
            float beacon=step(.82,rand(vec2(col,9.)))*exp(-length(vec2(fract(az*width+l*31.)-.5,(ray.y-top-.0016)*width*1.2))*9.)
              *(.5+.5*sin(skyTime*2.4+col));
            color=mix(color,tower,inside*(1.-l*.35));
            color+=vec3(1.,.18,.22)*beacon*.9;
          }
        }

        vec3 planet=normalize(vec3(.42,.30,-1.));
        vec2 q=vec2(dot(ray,normalize(vec3(1.,0.,.42))),dot(ray,vec3(-.10,.959,.247)));
        vec2 tilted=mat2(.94,-.342,.342,.94)*q;
        float r=length(q);
        float ring=length(tilted*vec2(1.,3.65));
        float rings=smoothstep(.047,.051,ring)*(1.-smoothstep(.084,.092,ring))
          *(.56+.44*sin(ring*1020.)*sin(ring*1020.))
          *(1.-.72*exp(-pow((ring-.065)*460.,2.)));
        float face=1.-smoothstep(.034,.0355,r);
        float sphere=sqrt(max(0.,1.-dot(q,q)/.001225));
        float terminator=smoothstep(-.82,.65,sphere*.74-q.x*22.+q.y*14.);
        float band=.72+.20*sin(q.y*380.+sin(q.x*85.)*1.5)+.08*sin(q.y*1120.-sphere*2.3);
        float planetView=smoothstep(.96,.995,dot(planet,ray));
        color+=vec3(.07,.125,.20)*exp(-r*19.)*planetView;
        color=mix(color,vec3(.17,.285,.45)*band*terminator+vec3(.036,.055,.12),face*planetView);
        color+=mix(vec3(.42,.27,.53),vec3(.30,.60,.69),smoothstep(-.032,.061,tilted.x))
          *rings*planetView*(1.-face*step(0.,tilted.y))*.68;
        color+=vec3(.12,.28,.46)*exp(-abs(r-.035)*600.)*planetView*.52;

        vec3 moon=normalize(vec3(-.34,.22,-1.));
        float angle=length(cross(moon,ray));
        float visible=step(.90,dot(moon,ray));
        float moonDisk=visible*(1.-smoothstep(.012,.0134,angle));
        float crescent=1.-smoothstep(.0115,.0142,length(cross(normalize(vec3(-.35,.225,-1.)),ray)));
        float moonLight=moonDisk*(.19+.81*(1.-crescent));
        color+=vec3(.46,.61,.80)*moonLight*.63+vec3(.024,.061,.093)*visible*exp(-angle*54.);
        for(int i=0;i<2;i++){
          float f=float(i);
          float phase=fract(skyTime*(.035+f*.007)+.34+f*.41);
          float x=-.85+phase*1.7;
          float dy=ray.y-(.16+f*.27+.080*x);
          float dx=az-x;
          vec2 delta=vec2(dx,dy);
          float pulse=smoothstep(.035,.13,phase)*(1.-smoothstep(.84,.97,phase));
          float head=exp(-length(delta*vec2(1.,1.5))*380.);
          float trail=exp(-abs(dy+.080*dx)*620.)*exp(min(0.,dx)*58.)*step(dx,0.)*step(-.105,dx);
          color+=mix(vec3(.38,.69,1.),vec3(.72,.33,.83),f)*pulse*(head*.92+trail*.50);
        }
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
  const material = new T.ShaderMaterial({
    uniforms: { travel:{value:0}, player:{value:0}, beams:{value:1}, heading:{value:0}, lowDetail:{value:0}, highDetail:{value:0}, rainTime:{value:0}, tunnel:{value:new T.Vector2(1e5,1e5)} },
    vertexShader:`
      varying vec3 road;
      void main(){road=vec3((uv.x-.5)*22.7,0.,160.-uv.y*1050.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      uniform float travel,player,beams,heading,lowDetail,highDetail,rainTime;
      uniform vec2 tunnel;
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
        if(lowDetail>.5){
          float ahead=max(0.,-road.z);
          float edge=1.-smoothstep(9.,10.25,side);
          float dash=1.-smoothstep(5.7,5.85,mod(z+1.,13.2));
          float marks=line(abs(mod(x,3.65)-1.825),.064)*dash*(1.-step(7.25,side));
          marks+=line(abs(side-9.2),.085)*.85;
          vec3 c=mix(vec3(.075,.087,.114),vec3(.141,.154,.185),edge);
          float laneLight=1.-smoothstep(.9,2.8+ahead*.064,abs(x-player-heading*ahead));
          float beam=laneLight*smoothstep(2.,9.,ahead)*(1.-smoothstep(36.,110.,ahead))*beams;
          c+=vec3(.115,.151,.208)*beam;
          c=mix(c,vec3(.60,.64,.72),clamp(marks,0.,1.));
          c+=vec3(.25,.14,.029)*line(abs(side-9.51),.05);
          gl_FragColor=vec4(mix(c,vec3(.14,.165,.243),smoothstep(80.,435.,ahead)),1.);
          return;
        }
        float joint=abs(mod(z+23.,46.)-23.);
        // Inside a tunnel the road is dry and lit from the ceiling.
        float inside=smoothstep(tunnel.x-2.,tunnel.x+6.,-road.z)*(1.-smoothstep(tunnel.y-6.,tunnel.y+2.,-road.z));
        float wet=noise(vec2(x*1.33,z*.15))*(1.-inside*.75);
        float puddles=smoothstep(.34,.72,wet*.72+noise(vec2(x*.77,z*.047))*.28);
        float grit=noise(vec2(x*10.9,z*4.9))-.5;
        float fleck=(hash(floor(vec2(x*46.,z*41.)))-.5)*.035;
        float closeFade=1.-smoothstep(18.,82.,abs(road.z));
        float edge=1.-smoothstep(9.0,10.25,side);
        float laneWear=smoothstep(.13,.26,abs(abs(mod(x,3.65)-1.825)-.81));
        vec3 asphalt=mix(vec3(.100,.111,.137),vec3(.145,.150,.161),wet*.39);
        asphalt-=vec3(.01,.014,.018)*(1.-laneWear);
        vec3 c=mix(vec3(.072,.079,.098),asphalt,edge);
        c+=(grit*.035+fleck)*closeFade;
        // White broken stripes at ±1.825 and ±5.475.
        float dash=1.-smoothstep(5.7,5.85,mod(z+1.,13.2));
        float marks=line(abs(mod(x,3.65)-1.825),.045)*dash*(1.-step(7.25,side));
        marks+=line(abs(side-9.2),.061)*.78;
        c=mix(c,vec3(.48,.515,.57),clamp(marks,0.,1.));
        c+=vec3(.22,.12,.025)*line(abs(side-9.51),.039);
        float reflectors=(1.-smoothstep(.070,.22,abs(mod(z+3.,13.2)-6.6)))
          *line(abs(mod(x,3.65)-1.825),.059)*(1.-step(7.25,side));
        c+=vec3(.49,.58,.70)*reflectors*closeFade;
        c*=1.-line(joint,.10)*.26;
        float lamps=abs(mod(z+24.,48.)-24.);
        float street=1./(1.+pow(lamps*.12,2.)+pow((side-8.7)*.26,2.))*(1.-inside);
        float curb=exp(-pow((side-8.1)*1.12,2.));
        float streak=exp(-lamps*.042)*curb*(.55+.45*puddles);
        float film=pow(puddles,2.)*(.6+.4*noise(vec2(x*5.,z*.12)));
        vec3 neonTint=mix(vec3(.066,.184,.234),vec3(.218,.080,.209),smoothstep(-4.,4.,x));
        c+=vec3(.105,.157,.205)*street + neonTint*streak*(.39+film*1.35);
        c+=vec3(.047,.061,.108)*film*(1.-smoothstep(90.,210.,abs(road.z)));
        // Soft neon spill from the barrier strips: blue on the left, red on the right.
        vec3 spill=x<0. ? vec3(.07,.15,.55) : vec3(.55,.06,.18);
        c+=spill*exp(-pow((side-9.5)*1.7,2.))*(.22+film*.9)*(1.-smoothstep(120.,320.,abs(road.z)));
        float cell=mod(z,12.)-6.;
        float overhead=exp(-cell*cell/22.)*(exp(-pow((side-4.2)*.38,2.))+.35);
        c+=inside*(vec3(.055,.06,.07)+vec3(.15,.165,.18)*overhead);
        if(highDetail>.5){
          // High only: long lamp reflections that stretch toward the driver
          // across the wet lanes, and rain rings rippling in the puddles.
          float toLamp=mod(z+24.,48.)-24.;
          float behind=step(toLamp,0.)*exp(toLamp*.085);
          float shimmer=.65+.35*noise(vec2(x*2.6,z*1.4-rainTime*3.));
          float column=exp(-pow((side-8.55)*1.35,2.))+exp(-pow((side-7.2)*1.9,2.))*.35;
          c+=vec3(.30,.42,.55)*column*behind*shimmer*(.35+film*1.4)*(1.-smoothstep(60.,180.,abs(road.z)));
          vec2 drop=vec2(x,z)*1.25;
          vec2 dropCell=floor(drop);
          float age=fract(rainTime*.9+hash(dropCell));
          float ring=length(fract(drop)-.25-.5*vec2(hash(dropCell+3.),hash(dropCell+7.)))-age*.42;
          float ripple=exp(-ring*ring*900.)*(1.-age)*step(.45,hash(dropCell+11.));
          c+=vec3(.20,.26,.34)*ripple*puddles*(1.-smoothstep(6.,28.,abs(road.z)));
          c+=vec3(.05,.06,.085)*pow(film,3.)*exp(-max(0.,-road.z)*.01);
        }
        float ahead=max(0.,-road.z);
        float center=player+heading*ahead;
        float lateral=x-center;
        float spread=.82+ahead*.064;
        float left=exp(-pow((lateral+.83)/spread,2.));
        float right=exp(-pow((lateral-.83)/(spread*1.17),2.));
        float wash=smoothstep(1.5,9.,ahead)*(1.-smoothstep(28.,92.,ahead));
        float spec=film*exp(-ahead*.016);
        float beamsOn=(left*.43+right*.57)*wash*beams;
        c+=vec3(.16,.22,.31)*beamsOn*(.95+spec*.95+marks*.56);
        float horizon=1.-exp(-pow(abs(road.z)*.0045,1.3));
        vec3 haze=mix(vec3(.133,.159,.238),vec3(.232,.175,.187),street*.27);
        c=mix(c,haze,horizon);
        gl_FragColor=vec4(c,1.);
      }
    `
  });
  const road = new T.Mesh(new T.PlaneGeometry(22.7,1050,1,80),material);
  road.frustumCulled=false;
  return road;
}

const CHUNK = 144;
// Neon palette for the 405/I-5 skyline: the original cyan and violet joined by
// deep blue, red and hot pink. Each sign color has a softer crown tint.
const NEON = [
  {edge:0x43cfed,crown:0x72aecb},
  {edge:0xc061de,crown:0xa77dbb},
  {edge:0x2f5bff,crown:0x4f74ff},
  {edge:0xff2a3c,crown:0xff5a66},
  {edge:0xff3fa4,crown:0xe46cb1},
  {edge:0x1f8cff,crown:0x5aa4ff},
];
// Facade bodies: slate, plus deep navy and oxblood towers.
const BODY = [0x202938,0x292b39,0x192536,0x303348,0x0d1b4a,0x13265e,0x3a0f1c,0x4a1424];
const RAIN_BASE = 126, RAIN_MAX = 300;
function roadside(texture,cash=false) {
  const patterns = [];
  for (let variant=0;variant<4;variant++) {
    const group = new T.Group();
    const structure = batch(unit,makeBasic(0xffffff),560);
    const windows = batch(unit,makeBasic(0xffffff),880);
    const neon = batch(unit,new T.MeshBasicMaterial({color:0xffffff,toneMapped:false}),460);
    const neonHalo = batch(plane,new T.MeshBasicMaterial({map:texture,transparent:true,
      depthWrite:false,blending:T.AdditiveBlending,opacity:.43,toneMapped:false}),96);
    neonHalo.name='neon halo';
    const terrain = new T.Mesh(new T.PlaneGeometry(238,CHUNK), makeBasic(0x101723));
    terrain.rotation.x=-Math.PI/2;
    terrain.position.set(0,-.018,-CHUNK/2);
    group.add(terrain,structure,windows,neon,neonHalo);
    for (const side of [-1,1]) {
      const setback=cash && side===1 ? 30 : 0;
      for(let j=0;j<13;j++) {
        const seed=variant*163+side*37+j*8;
        const near=j<6;
        const h=(near?5:12)+mixSeed(seed+2)*(near?17:36);
        const x=side*((near?21:41)+mixSeed(seed+3)*(near?9:35))+setback;
        const d=7+mixSeed(seed+6)*12;
        const w=5+mixSeed(seed+5)*10;
        const z=-10-(j%(near?6:7))*(near?23:20)-mixSeed(seed)*8;
        const body=BODY[Math.floor(mixSeed(seed+8)*BODY.length)];
        boxAt(structure,structure.count,x,h/2-.1,z,w,h,d,body);
        const facade=(j+variant+(side===1?2:0))%4;
        const roofHeight=.45+mixSeed(seed+31)*1.15;
        boxAt(structure,structure.count,x,h-.11,z,w+.33,.27,d+.27,0x2a3447);
        boxAt(structure,structure.count,x+w*.13,h+roofHeight*.46,z+d*.09,w*.49,roofHeight,d*.37,0x253344);
        const glassX=x-side*(w*.5+.028);
        const sign=NEON[Math.floor(mixSeed(seed+37)*NEON.length)];
        const edgeColor=sign.edge, crownColor=sign.crown;
        const accent=NEON[(Math.floor(mixSeed(seed+41)*NEON.length)+3)%NEON.length].edge;
        const faceZ=z+d*.5+.042;
        boxAt(neon,neon.count,glassX,h-.17,z,.052,.086,d*.86,crownColor);
        boxAt(neon,neon.count,x,h-.17,faceZ,w*.89,.086,.055,crownColor);
        // Neon floor bands wrap the street-facing and road-facing sides.
        const bands=near ? 1+Math.floor(mixSeed(seed+43)*3) : Math.floor(mixSeed(seed+43)*3);
        for(let band=0;band<bands;band++) {
          const y=h*(.3+band*.22)+mixSeed(seed+47+band)*1.2;
          if(y>h-1) break;
          const color=band%2 ? accent : edgeColor;
          boxAt(neon,neon.count,x,y,faceZ,w*.98,.07,.05,color);
          boxAt(neon,neon.count,glassX,y,z,.05,.07,d*.98,color);
        }
        // Far towers get glowing corner pillars so the skyline reads in color.
        if(!near && mixSeed(seed+53)>.35) {
          for(const corner of [-1,1]) boxAt(neon,neon.count,glassX,h*.5,z+corner*d*.49,.06,h*.96,.06,edgeColor);
          boxAt(neonHalo,neonHalo.count,glassX-side*.3,h*.72,z,3.2,4.6,1,edgeColor);
        }
        if((j+variant)%4===0) {
          const spire=1.7+mixSeed(seed+311)*2.8;
          boxAt(structure,structure.count,x,h+spire*.44,z,w*.18,spire,d*.24,0x284056);
          boxAt(neon,neon.count,x,h+spire-.07,z,.13,.98,.12,edgeColor);
          boxAt(neonHalo,neonHalo.count,x,h+spire+.16,z+.12,2.4,2.75,1,edgeColor);
        }
        if(near) {
          const plinth=Math.min(2.7,h*.27);
          boxAt(structure,structure.count,x,plinth*.5-.09,z,w+.34,plinth,d+.33,0x283341);
          if(facade===0 || facade===2) {
            boxAt(structure,structure.count,glassX-side*.45,plinth+.13,z,1.16,.26,d*.69,0x3b4654);
            boxAt(windows,windows.count,glassX-side*1.03,plinth-.02,z,.034,.064,d*.62,0x91a6b8);
          }
          if(facade===1 || facade===3) {
            for(let rib=-2;rib<=2;rib++) {
              boxAt(structure,structure.count,glassX-side*.035,h*.52,z+rib*d*.16,.12,h*.83,.10,0x384c5e);
              boxAt(structure,structure.count,x+rib*w*.16,h*.52,faceZ+.03,.11,h*.83,.10,0x304355);
            }
          }
          for(let tier=1;tier<=2;tier++) {
            boxAt(structure,structure.count,glassX,h*tier/3,z,.035,.16,d*.94,0x354254);
          }
          for(const sideZ of [-1,1]) {
            const depth=z+sideZ*d*.38;
            boxAt(neon,neon.count,glassX,h*.51,depth,.070,h*.77,.082,edgeColor);
          }
          boxAt(neon,neon.count,x+w*.37,h*.54,faceZ,.084,h*.77,.063,edgeColor);
          boxAt(neonHalo,neonHalo.count,x+w*.37,h*.83,faceZ+.04,2.7,3.8,1,edgeColor);
          if((j+variant)%3===1) {
            boxAt(structure,structure.count,glassX-side*.22,h*.37,z,.48,h*.23,d*.63,0x213b55);
            boxAt(neon,neon.count,glassX-side*.47,h*.48,z,.055,.095,d*.60,edgeColor);
          }
        }
        if (mixSeed(seed+22)>.70) {
          boxAt(windows,windows.count,x,h+.25,z,.10,.52,.10,mixSeed(seed+23)>.5?0xff2a3c:0x3d6bff);
        }
        const cols= Math.floor(w/1.8);
        const floors=Math.min(12,Math.floor(h/2.75));
        for(let a=0;a<cols;a++) for(let floor=0;floor<floors;floor++) {
          const random=mixSeed(seed+a*32+floor*25+4);
          if(random<.31 || windows.count>=872) continue;
          const y=1.78+floor*2.65;
          const tint=random>.95 ? 0xf1bd89 : random>.90 ? 0xff4b5c : random>.85 ? 0x4a78ff : random>.72 ? 0x88b2d1 : random>.54 ? 0x516e8e : body===0x3a0f1c || body===0x4a1424 ? 0x5a2233 : body===0x0d1b4a || body===0x13265e ? 0x223f8a : 0x354859;
          const paneW=facade===0?1.04:.59, paneH=facade===1?1.38:facade===2?.48:.83;
          boxAt(windows,windows.count,x+(a-(cols-1)/2)*1.5,y,z+d/2+.03,paneW,paneH,.05,tint);
          if(near && (floor+a)%3!==1) {
            const depth=-d*.39+(a+.5)*(d*.75/cols);
            boxAt(windows,windows.count,glassX,y,z+depth,.047,paneH,.86,tint);
          }
        }
      }
    }
    [structure,windows,neon,neonHalo].forEach(flush);
    patterns.push(group);
  }
  return patterns;
}

function generateEnvironment(renderer) {
  const studio = new T.Scene();
  studio.background = new T.Color(0x212a44);
  function strip(x,y,z,w,h,d,color,intensity) {
    const mat = makeBasic(color);
    mat.color.multiplyScalar(intensity);
    const m = new T.Mesh(unit,mat);
    m.scale.set(w,h,d);m.position.set(x,y,z);studio.add(m);
  }
  strip(-5,3,0,.09,.75,15,0x82b9ff,2.4);
  strip(6,4,0,.09,1.8,15,0xffc899,1.15);
  strip(-1,6,-3,1.9,.12,7,0xd9e5ff,1.35);
  strip(0,2,8,8,.33,.09,0x7777ee,1.2);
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
    material.envMapIntensity = .63;
    if(material.name==='Paint') material.color.set(white);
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
    this.scene.fog=new T.FogExp2(0x383b53,.00335);
    this.camera=new T.PerspectiveCamera(cockpitFov(0,0),1,.09,850);
    this.camera.layers.enable(COCKPIT_LAYER);
    this.camera.layers.enable(NAMETAG_LAYER);
    this.glassViewport=new T.Vector2();
    this.camera.rotation.order='YXZ';
    this.scene.add(this.camera);
    this.nametags=new Nametags(this.scene);
    this.sky=backdrop();
    this.scene.add(this.sky);
    const ambient=new T.HemisphereLight(0xb8cdff,0x58434b,1.51);
    const rim=new T.DirectionalLight(0xb8d0ff,1.53);
    rim.position.set(-4,6,7);
    const warm=new T.DirectionalLight(0xffc49c,.79);
    warm.position.set(5,4,-3);
    this.scene.add(ambient,rim,warm);
    this.streetLights=[-1,1].flatMap(side=>[0,48].map(offset=>{
      const light=new T.PointLight(side===1?0x9fc9ff:0xbdedff,85,27,2);
      this.scene.add(light);
      return {side,offset,light};
    }));
    this.headlights=new T.SpotLight(0xcddeff,2700,82,Math.PI*.165,.62,2);
    this.scene.add(this.headlights,this.headlights.target);
    this.environment=generateEnvironment(this.renderer);
    this.scene.environment=this.environment.texture;
    this.glowTexture=makeGlow();
    const lampCount=36;
    this.lampPosts=batch(unit,makeBasic(0x4b5261),lampCount*2);
    this.lampBulbs=batch(unit,makeBasic(0xc3edff),lampCount);
    this.lampHalos=batch(plane,new T.MeshBasicMaterial({map:this.glowTexture,color:0xa0d7ff,
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:.8}),lampCount);
    // High only: a soft cone of light falling through the rain under each lamp.
    this.lampBeams=batch(plane,new T.MeshBasicMaterial({map:makeBeam(),color:0x9fd2ff,
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:.34,side:T.DoubleSide,fog:false}),lampCount);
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
    this.shadows=batch(plane,new T.MeshBasicMaterial({color:0x02040a,map:this.glowTexture,
      depthWrite:false,transparent:true,opacity:.92}),max);
    this.lightFlares=batch(plane,new T.MeshBasicMaterial({map:this.glowTexture,
      depthWrite:false,transparent:true,blending:T.AdditiveBlending,opacity:.66}),max*3);
    this.reflections=batch(plane,new T.MeshBasicMaterial({map:this.glowTexture,
      depthWrite:false,transparent:true,blending:T.AdditiveBlending,opacity:.48}),max*2);
    this.indicators=batch(unit, makeBasic(0xffffff),MAX_TRAFFIC_COUNT*3);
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
      const mesh=batch(part.geometry,part.material,1);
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
      for(const mesh of set.flat()) mesh.visible=key===detail;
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
    for(const {light} of this.streetLights) light.intensity=on?0:85;
    for(const group of this.roadside) group.visible=!on;
    this.sky.rotation.y=0;
    this.sky.material.uniforms.mountains.value=on?1:0;
    this.scene.fog.density=on?.0024:.00335;
    this.tunnels.setVisible(!on);
  }

  selectRoadside(cashRun) {
    if(this.cashRoadside===cashRun) return;
    if(this.roadside) this.scene.remove(...this.roadside);
    if(!this.roadsideSets.has(cashRun)) {
      const templates=roadside(this.glowTexture,cashRun);
      this.roadsideSets.set(cashRun,Array.from({length:7},(_,i)=>templates[i%4].clone()));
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

  renderCabin(sharp) {
    const renderer=this.renderer,camera=this.camera;
    if(this.sharpGlass!==sharp) {
      this.sharpGlass=sharp;
      this.cockpit.panes.forEach((pane,i)=>{
        pane.material=sharp ? this.clearGlass[i===0?0:1] : this.cockpit.glazing[i];
      });
    }
    if(sharp) {
      camera.layers.enable(GLASS_LAYER);
      renderer.render(this.scene,camera);
      camera.layers.disable(GLASS_LAYER);
      return;
    }
    renderer.render(this.scene,camera);
    renderer.copyFramebufferToTexture(this.glassFrame);
    const previousLayers=camera.layers.mask;
    camera.layers.set(GLASS_LAYER);
    renderer.autoClear=false;
    renderer.render(this.scene,camera);
    renderer.autoClear=true;
    camera.layers.mask=previousLayers;
  }

  onImpact(strength=1) { this.kick=Math.max(this.kick,.4*strength); }

  setVehicles(drive,demo,frame) {
    this.vehicleBatches.forEach(mesh=>{mesh.count=0;});
    [this.shadows,this.lightFlares,this.reflections,this.indicators].forEach(mesh=>{mesh.count=0;});
    this.addVehicle(drive.x,0,0,0,0xa8b6bf,true,0,false,-drive.heading);
    const tags=[];
    for(const car of drive.traffic) {
      const limit=this.ultra?380:460;
      if(car.s>limit || ((this.ultra || drive.runMode==='online') && car.s< -140)) continue;
      const demoOffset=demo ? -22:0;
      const point=frame.point(car.x,car.s+demoOffset);
      this.addVehicle(point.x,point.z,car.vx,trafficModel(car),car.color ? Number('0x'+car.color.slice(1)) : carColors[car.i%carColors.length],false,trafficBlinker(car),car.braking,point.yaw,car.isFriend);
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

  floorGlow(batchMesh,x,z,w,l,color,y) {
    const i=batchMesh.count;
    if(i>=batchMesh.instanceMatrix.count) return;
    calc.position.set(x,y,z);calc.rotation.set(-Math.PI/2,0,0);calc.scale.set(w,l,1);
    calc.updateMatrix();
    batchMesh.setMatrixAt(i,calc.matrix);
    if(color!==undefined) batchMesh.setColorAt(i,scratchColor.set(color));
    batchMesh.count++;
  }

  addVehicle(x,z,vx,kind,color,player,blinker=0,braking=false,roadYaw=0,friend=false) {
    const fleet=player ? this.playerExterior : this.fleets[kind];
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
      if(mesh.material.name==='Paint') mesh.setColorAt(index,scratchColor.set(color));
      mesh.count++;
    }
    const {deck,length,lamps}=TRAFFIC_MODELS[kind];
    const rear=length*scale;
    if(!this.ultra) this.floorGlow(this.shadows,x,z,3.6*scale,6.5*scale,undefined,.023);
    if(z> -155 && z<this.camera.position.z+3) {
      const tall=lamps==='upright';
      const y=(deck-(tall?.20:.115))*scale;
      const lightScale=braking ? 1.4 : 1;
      for(const side of [-1,1]) {
        const lx=x+side*(tall?.76:.57)*scale+steer*rear;
        if(this.ultra) {
          if(braking) {
            const dx=side*(tall?.76:.57)*scale;
            const lx=x+dx*Math.cos(steer)-rear*Math.sin(steer);
            const lz=z+dx*Math.sin(steer)+rear*Math.cos(steer);
            boxAt(this.indicators,this.indicators.count,lx,y,lz+.06,.20*scale,.10*scale,.05,0xff5368,-steer);
          }
        } else {
          this.flare(lx,y,z+rear+.09*scale,(tall?.62:.86)*scale*lightScale,
            (tall?.80:.55)*scale*lightScale,braking?0xff6272:0xff2949);
          this.floorGlow(this.reflections,lx,z+rear+2.15*scale,1.1*scale*lightScale,7.5*scale,braking?0xff5860:0xff3657,.027);
        }
      }
      if(blinker) {
        const corner=blinker*.78;
        const back=rear+.10;
        const lx=x+corner*Math.cos(steer)-back*Math.sin(steer);
        const lz=z+corner*Math.sin(steer)+back*Math.cos(steer);
        boxAt(this.indicators,this.indicators.count,lx,deck-.095,lz,.30,.10,.09,0xffb62f);
        if(!this.ultra) this.flare(lx,deck-.095,lz+.05,.95,.51,0xffa626);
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
    position.y=ease(position.y,1.235,snap,dt);
    position.z=ease(position.z,.30*Math.cos(heading)+DRIVER_SEAT_X*Math.sin(heading),snap,dt);
    this.kick=Math.max(0,this.kick-dt*1.25);
    const bumpX=Math.sin(clock*59)*this.kick*.19*options.motionScale;
    const bumpY=Math.cos(clock*47)*this.kick*.23*options.motionScale;
    this.target.set(position.x+22*Math.sin(options.viewHeading)+bumpX,
      .36+bumpY+options.driveMotion*.16,position.z-22*Math.cos(options.viewHeading));
    this.camera.lookAt(this.target);
    this.camera.rotateZ(-this.cameraSteer*.001 + this.kick*Math.sin(clock*52)*.027*options.motionScale);
    this.camera.fov=ease(this.camera.fov,targetFov,snap,dt);
    this.camera.updateProjectionMatrix();
    this.cockpit.wheel.rotation.z=options.wheelAngle;
    const lampPhase=drive.distance%48;
    const lampDistance=Math.min(lampPhase,48-lampPhase);
    const onMountain=drive.runMode==='mountain' && !demo;
    const inTunnel=!onMountain && !demo && tunnelAt(drive.distance,-4);
    const tunnelPhase=drive.distance%TUNNEL_LIGHT_SPACING-TUNNEL_LIGHT_SPACING/2;
    const cabinIllumination=onMountain ? 0 : inTunnel ? .45+.4*Math.exp(-tunnelPhase*tunnelPhase/6) : Math.exp(-lampDistance*lampDistance/165);
    this.cockpit.draw(drive,demo ? 850 : options.rpm,cabinIllumination);
    this.sky.position.copy(position);
    this.sky.material.uniforms.skyTime.value=clock;
    this.sky.material.uniforms.detail.value=this.ultra || options.graphics==='performance'?0:this.high?2:1;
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
          const lamp=frame.point(side*9.25,offset-lampPhase);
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
      for(let i=0;i<this.roadside.length;i++) {
        const offset=((i-index)%this.roadside.length+this.roadside.length)%this.roadside.length;
        const group=this.roadside[i];
        group.visible=!this.ultra || offset<=4;
        if(!group.visible) continue;
        group.getObjectByName('neon halo').visible=!this.ultra;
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
    this.lightFlares.material.opacity=sharp?.36:.66;
    this.reflections.material.opacity=sharp?.23:.48;
    this.setVehicles(drive,demo,frame);
    this.renderCabin(sharp);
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
