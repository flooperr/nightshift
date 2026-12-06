import { clamp, ease, trafficBlinker, BARRIER_FACE, MAX_SPEED, PLAYER_CAR_SCALE } from './driving.js';
import { createCockpitDisplays } from './cockpit-displays.js';
import { cockpitFov, COCKPIT_PULLBACK, DRIVER_SEAT_X } from './cockpit-camera.js';
import { TRAFFIC_MODELS, trafficModel } from './traffic-visuals.js';
import { FORK_DISTANCE, ROUTE_SIGNS, routeFrame } from './route.js';
import { makeExitSign } from './route-signs.js';
import { speedInMph } from './units.js';
import { REDLINE_RPM } from './transmission.js';
import { cashRampsNear, RAMP_HALF_WIDTH, rampCenter, rampEntrance, rampSign, freewayPoleX } from './cash-run.js';

const rand=n=>((Math.sin(n*127.1+29.7)*43758.5453)%1+1)%1;
export const palette=['#657f9b','#784f65','#a1aab6','#547484','#7b7167','#59737a','#527f76','#685b83'];
const shade=(color,k)=>{
  const n=parseInt(color.slice(1),16);
  return `rgb(${(n>>16)*k|0},${((n>>8)&255)*k|0},${(n&255)*k|0})`;
};

export class CompatibilityWorld {
  constructor(canvas) {
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d');
    if(!this.ctx) throw new Error('Canvas rendering is unavailable.');
    this.accent=getComputedStyle(canvas).getPropertyValue('--accent').trim();
    this.kick=0;
    this.eye=0;
    this.cameraSteer=0;
    this.exitSigns=new Map();
    this.cashSigns=new Map();
    this.resize();
  }

  setQuality(quality) {
    if(this.quality===quality) return;
    this.quality=quality;
    this.resize();
  }

  resize() {
    const limit={ultra:.52,performance:.8,balanced:1.25,high:1.65}[this.quality]??1.25;
    this.w=this.canvas.clientWidth||innerWidth;
    this.h=this.canvas.clientHeight||innerHeight;
    const dpr=Math.min(devicePixelRatio,limit,this.quality==='ultra'?430/this.h:Infinity);
    this.canvas.width=Math.round(this.w*dpr);
    this.canvas.height=Math.round(this.h*dpr);
    this.ctx.setTransform(dpr,0,0,dpr,0,0);
  }

  onImpact(strength=1) { this.kick=Math.max(this.kick,.38*strength); }
  populate() {}

  at(x,y,z) {
    const position=this.route.point(x,z);
    return this.projectLocal(position.x,y,-position.z);
  }

  projectLocal(x,y,z) {
    const right=x-this.eye,forward=z+this.cameraBack;
    const depth=Math.max(1.7,forward*this.cameraCos+right*this.cameraSin);
    const scale=this.lens/depth;
    const across=right*this.cameraCos-forward*this.cameraSin;
    return [this.vanish+across*scale,this.horizon+(this.eyeHeight-y)*scale,scale];
  }

  polygon(points,color) {
    const c=this.ctx;
    c.fillStyle=color;
    c.beginPath();
    points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
    c.closePath();c.fill();
  }

  quad(x1,x2,y,z1,z2,color) {
    this.polygon([this.at(x1,y,z1),this.at(x2,y,z1),this.at(x2,y,z2),this.at(x1,y,z2)],color);
  }

  glow(x,y,r,color,stretch=1) {
    if(r<2||!Number.isFinite(r)) return;
    const c=this.ctx;
    c.save();
    c.translate(x,y);c.scale(1,stretch);
    const g=c.createRadialGradient(0,0,0,0,0,r);
    g.addColorStop(0,color);g.addColorStop(1,'transparent');
    c.fillStyle=g;c.fillRect(-r,-r,r*2,r*2);
    c.restore();
  }

  draw(drive,options,dt,time) {
    const menu=options.mode==='menu';
    const ultra=options.graphics==='ultra';
    const sharp=ultra || drive.runMode==='online' || options.graphics==='performance';
    const c=this.ctx,w=this.w,h=this.h;
    const speed=drive.speed/MAX_SPEED;
    this.route=routeFrame(drive.distance);
    this.kick=Math.max(0,this.kick-dt*1.25);
    this.cameraCos=Math.cos(options.viewHeading);
    this.cameraSin=Math.sin(options.viewHeading);
    const seatCos=Math.cos(drive.heading),seatSin=Math.sin(drive.heading);
    const seatX=drive.x+DRIVER_SEAT_X*seatCos-.30*seatSin;
    this.eye=ease(this.eye,seatX,options.snap?1000:8,dt);
    this.eyeHeight=1.235;
    this.cameraBack=.30*seatCos+DRIVER_SEAT_X*seatSin;
    const fov=cockpitFov(speed,options.driveMotion,options.motionScale);
    this.fov=options.snap ? fov : ease(this.fov??fov,fov,5.6,dt);
    this.lens=h/(2*Math.tan(this.fov*Math.PI/360));
    this.horizon=h*(.48+options.driveMotion*.006)+Math.sin(time*58)*this.kick*17*options.motionScale;
    const steerTarget=menu ? 0 : clamp(drive.vx,-10,10);
    this.cameraSteer=options.snap ? steerTarget : ease(this.cameraSteer,steerTarget,7,dt);
    this.vanish=w*.5-this.cameraSteer*.3;
    this.drawSky(time,ultra);
    const ground=c.createLinearGradient(0,this.horizon,0,h);
    ground.addColorStop(0,'#242c43');ground.addColorStop(.55,'#111928');ground.addColorStop(1,'#0d1422');
    c.fillStyle=ground;c.fillRect(0,this.horizon+4,w,h-this.horizon);
    const asphalt=c.createLinearGradient(0,this.horizon,0,h);
    asphalt.addColorStop(0,'#484e65');asphalt.addColorStop(.30,'#2d384d');asphalt.addColorStop(1,'#171e2d');
    const distance=drive.distance;
    const ramps=drive.cashRun?cashRampsNear(distance):[];
    this.drawBranch(distance,ultra?36:18);
    const roadStep=ultra?28:12, roadEnd=ultra?455:690;
    for(let z=2;z<roadEnd;z+=roadStep) this.quad(-10.8,10.8,0,z,z+roadStep+.2,asphalt);
    if(!ultra) this.drawSurfaceDetail(drive);
    this.drawCashRoad(distance,ramps);
    const start=2;
    for(const s of [-1,1]){
      const wallEnd=ultra?448:610, wallStep=ultra?22:14;
      for(let z=start;z<wallEnd;z+=wallStep) {
        const end=z+wallStep+.2;
        this.quad(s*9.21,s*9.32,.018,z,end,'#65718a');
        if(s===1 && rampEntrance(ramps,distance+z+7)) continue;
        const wall=s*BARRIER_FACE;
        this.quad(wall,wall+s*.28,.53,z,end,'#465167');
        this.polygon([this.at(wall,0,z),this.at(wall,.53,z),
                      this.at(wall,.53,end),this.at(wall,0,end)],'#303848');
      }
    }
    const shift=distance%13.2;
    for(let j=ultra?33:43;j>=0;j--){
      const z=j*13.2-shift;
      if(z+5.8<start) continue;
      for(const x of [-5.475,-1.825,1.825,5.475])
        this.quad(x-.054,x+.054,.022,Math.max(start,z),z+5.8,z>120?'#5b657a':'#8e9aaf');
    }

    for(let i=ultra?7:13;i>=0;i--){
      const z=i*48-distance%48;
      if(z<start+1) continue;
      for(const s of [-1,1]){
        const pole=freewayPoleX(s,ramps,distance+z);
        const [x,y,k]=this.at(s*9.15,.04,z);
        if(!ultra) {
          this.glow(x,y,Math.min(132,k*4.6),'#8cd9ff5b',.52);
          this.glow(x,y,Math.min(64,k*1.8),'#b480ff3c',1.35);
        }
        const [px,py]=this.at(pole,6.1,z);
        const [bx,by]=this.at(pole,0,z);
        const [lx,ly]=this.at(s*9.22,6.1,z);
        c.strokeStyle='#666a79';c.lineWidth=clamp(k*.095,1,7);
        c.beginPath();c.moveTo(bx,by);c.lineTo(px,py);c.lineTo(lx,ly);c.stroke();
        if(!ultra) this.glow(lx,ly,k*1.62,'#a4dfff8a',.67);
        c.fillStyle='#d2f3ff';c.fillRect(lx-k*.25,ly-k*.048,k*.50,Math.max(1,k*.096));
      }
    }
    this.drawRoute(distance);
    this.drawCashSigns(distance,ramps);
    if(ultra) {
      const offset=menu?-13:0;
      const visible=drive.traffic.filter(car=>car.s+offset>=2 && car.s+offset<405);
      visible.sort((a,b)=>b.s-a.s);
      for(const car of visible) this.drawUltraCar(car,car.s+offset);
      this.glazeCabin(true,true);
      this.dash(drive,options,true);
      return;
    }
    const cars=drive.traffic.filter(car=>car.s>start+4&&car.s<405)
      .map(car=>({x:car.x,z:car.s+(menu?-13:0),vx:car.vx,kind:trafficModel(car),
        scale:car.isFriend ? PLAYER_CAR_SCALE : 1,palette:car.color??palette[car.i%palette.length],blinker:trafficBlinker(car),braking:car.braking,sharp}));
    cars.sort((a,b)=>b.z-a.z).forEach(car=>this.car(car));
    c.strokeStyle='#a9c7ee36';c.lineWidth=.65;
    c.beginPath();
    for(let i=0;i<64;i++){
      const a=(rand(i*2)+time*(.15+speed*.9))%1;
      const x=(rand(i)+a*.11)*w;
      const y=a*h;
      c.moveTo(x,y);c.lineTo(x+3+speed*5,y+5+a*11);
    }
    c.stroke();
    this.glazeCabin(sharp);
    this.dash(drive,options);
  }

  drawSky(time,ultra) {
    const c=this.ctx,w=this.w,h=this.h;
    if(ultra) {
      c.fillStyle='#111a31';
      c.fillRect(0,0,w,h);
      c.fillStyle='#293044';
      c.fillRect(0,this.horizon-3,w,8);
      for(let i=0;i<18;i++) {
        const height=h*(.023+rand(i+71)*.053);
        c.fillStyle=i%2?'#29364d':'#222d42';
        c.fillRect(w*i/17-w*.023,this.horizon-height,w*.044,height+3);
      }
      return;
    }
    const sky=c.createLinearGradient(0,0,0,this.horizon+55);
    sky.addColorStop(0,'#080f22');sky.addColorStop(.55,'#17223c');sky.addColorStop(1,'#70647b');
    c.fillStyle=sky;c.fillRect(0,0,w,h);
    for(let i=0;i<72;i++) {
      const x=rand(i*59)*w,y=rand(i*67+19)*this.horizon;
      const radius=rand(i*53+3);
      c.fillStyle=i%3?'#adcaf484':'#d7e3feaa';
      c.fillRect(x,y,radius+ .32,radius+.32);
    }
    const curtain=c.createLinearGradient(0,0,w,0);
    curtain.addColorStop(0,'#985ddd00');curtain.addColorStop(.27,'#8f56d23f');
    curtain.addColorStop(.73,'#49cdda46');curtain.addColorStop(1,'#49cdda00');
    c.save();
    c.strokeStyle=curtain;c.lineWidth=h*.058;c.shadowColor='#4b77cc';c.shadowBlur=h*.027;
    c.beginPath();c.moveTo(0,h*.285);c.bezierCurveTo(w*.35,h*.38,w*.6,h*(.14+Math.sin(time*.3)*.025),w,h*.225);c.stroke();
    c.restore();
    c.save();
    c.globalAlpha=.36;
    for(let i=0;i<5;i++) {
      this.glow(w*(.12+i*.19),this.horizon-h*(.105+rand(i+40)*.10),w*.19,
        i%2?'#6979b38c':'#9b649776',.24);
    }
    c.restore();
    const moonX=w*.27,moonY=h*.255,moonR=Math.max(3,h*.013);
    this.glow(moonX,moonY,moonR*3.4,'#8da3cc46');
    c.save();
    c.beginPath();c.arc(moonX,moonY,moonR,0,Math.PI*2);c.clip();
    c.fillStyle='#a3b8d1';c.fillRect(moonX-moonR,moonY-moonR,moonR*2,moonR*2);
    c.fillStyle='#3c4b67';c.beginPath();c.arc(moonX-moonR*.31,moonY-moonR*.24,moonR,0,Math.PI*2);c.fill();
    c.restore();
    const planetX=w*.756,planetY=h*.207,planetR=Math.max(7,h*.027);
    this.glow(planetX,planetY,h*.18,'#7797f751');
    this.glow(w*.48,this.horizon-h*.023,w*.36,'#8d66be46',.21);
    c.save();
    c.translate(planetX,planetY);c.rotate(-.30);
    c.strokeStyle='#b9bee992';c.lineWidth=Math.max(1,planetR*.11);
    for(const r of [1.55,1.90,2.10]){
      c.beginPath();c.ellipse(0,0,planetR*r,planetR*r*.27,0,Math.PI,Math.PI*2);c.stroke();
    }
    const globe=c.createRadialGradient(-planetR*.36,-planetR*.40,0,0,0,planetR);
    globe.addColorStop(0,'#a9cbf4');globe.addColorStop(.54,'#5877aa');globe.addColorStop(1,'#1b2e4f');
    c.fillStyle=globe;c.beginPath();c.arc(0,0,planetR,0,Math.PI*2);c.fill();
    for(const r of [1.55,1.90,2.10]){
      c.beginPath();c.ellipse(0,0,planetR*r,planetR*r*.27,0,0,Math.PI);c.stroke();
    }
    c.restore();
    for(let i=0;i<2;i++){
      const phase=(time*(.035+i*.007)+.34+i*.41)%1;
      const x=w*phase,y=h*(.27-i*.12-phase*.07);
      c.strokeStyle=i?'#d68ad9ad':'#9cdfffbd';c.lineWidth=1;
      c.beginPath();c.moveTo(x-18,y+18*h*.07/w);c.lineTo(x,y);c.stroke();
      this.glow(x,y,7,'#bed8ff94',.75);
    }
    for(let row=0;row<2;row++){
      for(let i=0;i<37;i++){
        const x=(i/35)*w-20-(this.eye*.48)*(row+1), width=w*.044*rand(i+436+row)+8;
        const height=(h*.021+rand(i*59+row)*h*.095)*(row?.83:1);
        const y=this.horizon-height+4+row*7;
        c.fillStyle=row?'#182334':'#2a3147';c.fillRect(x,y,width,height+10);
        const trim=rand(row*111+i*8)>.48?'#5dcedb':'#bb74cd';
        c.fillStyle=row?trim:'#35425a';c.fillRect(x-1,y,width+2,Math.max(1,h*.0025));
        if(row&&i%3===1) c.fillRect(x+width*.77,y+2,1.4,height*.9);
        c.fillRect(x+width*.2,y-height*.11,width*.5,height*.12);
        for(let j=0;j<7;j++){
          if(rand(i*13+j+row)<.38) continue;
          c.fillStyle=j%4?'#7784a2':'#c39572';
          c.fillRect(x+4+(j%2)*5,y+5+Math.floor(j/2)*5,2.2,1.2);
        }
      }
    }
  }

  drawSurfaceDetail(drive) {
    const distance=drive.distance;
    for(const side of [-1,1]) {
      const beamX=drive.x+side*.79+Math.sin(drive.heading)*5;
      for(let z=8;z<=70;z+=6){
        const [x,y,k]=this.at(beamX,.02,z);
        this.glow(x,y,Math.min(105,k*(.85+z*.065)),'#95bbf22b',.33);
      }
    }
    for(let i=0;i<38;i++) {
      const z=8+i*5.4-distance%5.4;
      const x=(rand(i+412+Math.floor(distance/5.4))*2-1)*8.7;
      const tile=i+Math.floor(distance/5.4);
      const width=.25+rand(tile*4+17)*1.6;
      this.quad(x-width,x+width,.009,z,z+2+rand(tile+19)*3,'#7b91b014');
    }
  }

  drawUltraCar(car,s) {
    const c=this.ctx;
    const {width,deck,roof,length}=TRAFFIC_MODELS[trafficModel(car)];
    const scale=car.isFriend?PLAYER_CAR_SCALE:1;
    const [x,y,k]=this.at(car.x,.03,Math.max(2,s-length*scale));
    const px=k*scale;
    const halfWidth=width*px;
    if(x+halfWidth<0 || x-halfWidth>this.w || px<.8) return;
    const color=car.color??palette[car.i%palette.length];
    const top=y-deck*px;
    c.fillStyle=color;
    c.fillRect(x-halfWidth,top,halfWidth*2,(deck-.15)*px);
    this.polygon([[x-halfWidth*.80,top],[x-halfWidth*.56,y-roof*px],
      [x+halfWidth*.56,y-roof*px],[x+halfWidth*.80,top]],'#24364b');
    const blinker=trafficBlinker(car);
    for(const side of [-1,1]) {
      c.fillStyle=blinker===side?'#ffc354':car.braking?'#ff7681':'#ee385a';
      c.fillRect(x+side*halfWidth*.69-px*.20,top+px*.07,px*.40,Math.max(px*.075,.8));
    }
  }

  drawCashRoad(distance,ramps) {
    for(const ramp of ramps) {
      const first=Math.max(distance+2,ramp.start);
      const last=ramp.finish+10;
      const at=(side,y,station)=>this.at(rampCenter(ramp,station)+side*RAMP_HALF_WIDTH,y,station-distance);
      for(let end=last;end>first;end-=7) {
        const start=Math.max(first,end-7.1);
        this.polygon([at(-1,.02,start),at(1,.02,start),at(1,.02,end),at(-1,.02,end)],'#27374a');
        for(const side of [-1,1]) {
          this.polygon([at(side,.025,start),at(side*.958,.025,start),
            at(side*.958,.025,end),at(side,.025,end)],'#62c9dd');
          if(side===1 || start>=ramp.entryEnd) {
            this.polygon([at(side,.05,start),at(side,.05,end),
              at(side,.45,end),at(side,.45,start)],'#42596b');
          }
        }
      }
      if(ramp.finish>first) {
        for(let stripe=0;stripe<12;stripe++) {
          const left=stripe/6-1,right=left+1/6;
          this.polygon([at(left,.028,ramp.finish-1),at(right,.028,ramp.finish-1),
            at(right,.028,ramp.finish+1),at(left,.028,ramp.finish+1)],stripe%2?'#32536a':'#9bf4ff');
        }
      }
    }
  }

  drawCashSigns(distance,ramps) {
    for(const ramp of this.cashSigns.keys()) {
      if(!ramps.includes(ramp)) this.cashSigns.delete(ramp);
    }
    for(const ramp of ramps) {
      if(!this.cashSigns.has(ramp)) this.cashSigns.set(ramp,
        [makeExitSign(rampSign(ramp)),makeExitSign(rampSign(ramp,true))]);
      const [entry,finish]=this.cashSigns.get(ramp);
      for(const [image,x,y,at] of [[entry,7.7,5,ramp.start-29],
        [finish,rampCenter(ramp,ramp.finish),3.8,ramp.finish]]) {
        if(at-distance<4) continue;
        const [sx,sy,k]=this.at(x,y,at-distance);
        this.ctx.drawImage(image,sx-k*3.9,sy-k*1.4,k*7.8,k*2.8);
      }
    }
  }

  drawBranch(distance,step=18) {
    if(distance<=FORK_DISTANCE-750 || distance>=FORK_DISTANCE+1450) return;
    for(let offset=Math.floor(1386/step)*step;offset>=0;offset-=step) {
      const a=this.route.branch(offset),b=this.route.branch(offset+step);
      if(-a.z<2 || -b.z<2) continue;
      const angle=Math.atan2(b.x-a.x,a.z-b.z);
      const halfWidth=6*Math.min(1,(offset+step)/115);
      const x=Math.cos(angle)*halfWidth,z=Math.sin(angle)*halfWidth;
      this.polygon([this.projectLocal(a.x-x,0,-a.z+z),this.projectLocal(a.x+x,0,-a.z-z),
        this.projectLocal(b.x+x,0,-b.z-z),this.projectLocal(b.x-x,0,-b.z+z)],'#283243');
    }
  }

  drawRoute(distance) {
    const c=this.ctx;
    for(const [sign] of this.exitSigns) {
      if(sign.at-distance<5 || sign.at-distance>710) this.exitSigns.delete(sign);
    }
    for(const sign of ROUTE_SIGNS) {
      const ahead=sign.at-distance;
      if(ahead<5 || ahead>710) continue;
      const [x,y,scale]=this.at(4.8,7.1,ahead);
      const width=scale*9.2,height=scale*3.3;
      if(x+width<0 || x-width>this.w) continue;
      for(const side of [-1,1]){
        const post=side*11.4;
        this.polygon([this.at(post-.12,0,ahead),this.at(post+.12,0,ahead),
          this.at(post+.12,8.85,ahead),this.at(post-.12,8.85,ahead)],'#566779');
      }
      const beam=[this.at(-11.4,8.85,ahead),this.at(11.4,8.85,ahead)];
      c.strokeStyle='#657382';c.lineWidth=Math.max(1,.22*scale);
      c.beginPath();c.moveTo(...beam[0].slice(0,2));c.lineTo(...beam[1].slice(0,2));c.stroke();
      let graphic=this.exitSigns.get(sign);
      if(!graphic) {
        graphic=makeExitSign(sign);
        this.exitSigns.set(sign,graphic);
      }
      c.drawImage(graphic,x-width/2,y-height/2,width,height);
      if(sign.isSplit) {
        const [bx,by]=this.at(-5.2,7.1,ahead);
        this.branchSign??=makeExitSign({name:'I-5 North',secondary:'Santa Ana',label:'↖'});
        c.drawImage(this.branchSign,bx-width*.44,by-height*.44,width*.88,height*.88);
      }
    }
  }

  car({x,z,vx,kind,palette:color,blinker,braking=false,scale=1,rear=false,heading,sharp=false}) {
    const c=this.ctx;
    const {deck,roof,width:modelW,length,back,roofBack,roofFront,glassFront,lamps}=TRAFFIC_MODELS[kind];
    const tallLamps=lamps==='upright';
    const rearFace=-length+.04;
    const frontFace=length-.08;
    const steer=clamp(vx*.014,-.25,.25);
    const sin=Math.sin(heading??0),cos=Math.cos(heading??0);
    const worldPoint=(dx,y,dz)=>heading===undefined
      ? [x+(dx+steer*dz)*scale,y*scale,z+(rear?-dz:dz)*scale]
      : [x+(dx*cos+dz*sin)*scale,y*scale,z-(dz*cos-dx*sin)*scale];
    const point=(...coords)=>this.at(...worldPoint(...coords));
    const [cx,cy,projection]=point(0,.02,0);
    if(projection<1.4) return;
    const k=projection*scale;
    this.glow(cx,cy,k*1.7,'#000b',.52);
    const panel=(vertices,fill)=>{
      const shape=vertices.map(p=>worldPoint(...p));
      const clipped=rear ? this.clipCarFace(shape) : shape;
      if(clipped.length>=3) this.polygon(clipped.map(p=>this.at(...p)),fill);
    };
    for(const s of [-1,1]){
      const lx=point(s*.58,deck-.12,-1.94);
      if(!rear) this.glow(lx[0],lx[1]+k*.54,k*.41,sharp?'#ff355a50':'#ff355aaa',1.35);
      panel([[s*.91,.11,-1.64],[s*1.03,.11,-1.64],[s*1.05,.62,-1.49],
              [s*1.02,.58,-1.09],[s*.81,.14,-1.11]],'#0b111b');
    }
    panel([[-modelW,.39,rearFace+.23],[-.85,.27,rearFace],[.85,.27,rearFace],[modelW,.39,rearFace+.23],
      [modelW,deck,-1.25],[.94,deck-.09,frontFace-.09],[-.94,deck-.09,frontFace-.09],[-modelW,deck,-1.25]],shade(color,.55));
    panel([[-modelW,deck,-1.51],[-.86,deck-.055,rearFace],[.86,deck-.055,rearFace],
      [modelW,deck,-1.51],[.91,deck+.08,1.15],[.74,deck-.08,frontFace],[-.74,deck-.08,frontFace],
      [-.91,deck+.08,1.15]],shade(color,.9));
    if(kind===5) {
      panel([[-.74,deck+.04,rearFace+.1],[.74,deck+.04,rearFace+.1],
        [.72,deck+.05,back-.14],[-.72,deck+.05,back-.14]],'#17212c');
      for(const side of [-1,1]) panel([[side*.74,deck+.12,rearFace+.1],[side*.88,deck+.12,rearFace+.1],
        [side*.88,deck+.13,back-.14],[side*.74,deck+.13,back-.14]],shade(color,.70));
    }
    panel([[-.77,deck+.041,back],[.77,deck+.041,back],[.66,roof,roofBack],
      [.60,roof-.021,roofFront],[.74,deck+.06,glassFront],[-.74,deck+.06,glassFront],
      [-.60,roof-.021,roofFront],[-.66,roof,roofBack]],'#24364a');
    panel([[-.66,roof,roofBack],[.66,roof,roofBack],[.60,roof-.021,roofFront],
      [-.60,roof-.021,roofFront]],shade(color,.77));
    if(rear) {
      panel([[-.60,roof-.021,roofFront],[.60,roof-.021,roofFront],[.74,deck+.06,glassFront],[-.74,deck+.06,glassFront]],'#182939');
      panel([[-.74,deck-.08,frontFace],[.74,deck-.08,frontFace],[.77,.22,frontFace+.10],[-.77,.22,frontFace+.10]],shade(color,.66));
      panel([[-.38,deck-.30,frontFace+.09],[.38,deck-.30,frontFace+.09],[.40,deck-.17,frontFace+.04],[-.40,deck-.17,frontFace+.04]],'#141e2e');
      for(const side of [-1,1]){
        panel([[side*.42,deck-.19,frontFace+.05],[side*.77,deck-.20,frontFace+.05],[side*.75,deck-.10,frontFace+.01],
          [side*.42,deck-.12,frontFace+.02]],blinker===side?'#ffc45a':'#e7f7ff');
      }
      return;
    }
    panel([[-.70,deck+.065,back],[.70,deck+.065,back],[.58,roof-.045,roofBack],[-.58,roof-.045,roofBack]],'#182939');
    panel([[-modelW,deck-.06,rearFace],[modelW,deck-.06,rearFace],
      [.84,.27,rearFace],[-.84,.27,rearFace]],shade(color,.65));
    if(lamps==='bar') panel([[-.76,deck-.11,rearFace-.02],[.76,deck-.11,rearFace-.02],
      [.76,deck-.078,rearFace-.02],[-.76,deck-.078,rearFace-.02]],'#ff6172');
    panel([[-.70,.32,rearFace-.015],[.70,.32,rearFace-.015],[.69,deck-.16,rearFace-.015],[-.69,deck-.16,rearFace-.015]],'#101722');
    panel([[-.16,deck-.24,rearFace-.025],[.16,deck-.24,rearFace-.025],[.16,deck-.14,rearFace-.025],[-.16,deck-.14,rearFace-.025]],'#a8aeb2');
    for(const s of [-1,1]){
      const light=point(s*(tallLamps?.77:.63),deck-.13,rearFace-.035);
      this.glow(light[0],light[1],k*(braking?.63:.42)*(sharp?.65:1),braking?'#ff5364ee':'#ff325fa3',.65);
      const zLamp=rearFace-.04;
      const inside=tallLamps?.72:.40, outside=tallLamps?.87:.84;
      const lower=deck-(tallLamps?.36:.16);
      panel([[s*inside,lower,zLamp],[s*outside,lower+.01,zLamp],
        [s*outside,deck-.08,zLamp],[s*inside,deck-.09,zLamp]],braking?'#ff7b85':'#ff3e62');
      panel([[s*(inside+.02),deck-.119,zLamp-.004],[s*(outside-.02),deck-.119,zLamp-.004],
        [s*(outside-.02),deck-.094,zLamp-.004],[s*(inside+.02),deck-.094,zLamp-.004]],'#ffd1d5');
    }
    if(blinker) {
      const light=point(blinker*.83,deck-.09,rearFace-.045);
      this.glow(light[0],light[1],Math.max(2,k*(sharp?.34:.52)),'#ffab32d9',.65);
      c.fillStyle='#ffc45a';
      c.fillRect(light[0]-Math.max(1,k*.12),light[1],Math.max(2,k*.24),Math.max(2,k*.08));
    }
    if(kind===0){
      for(const s of [-1,1]) panel([[s*.47,deck-.01,-1.82],[s*.57,deck-.01,-1.82],
        [s*.56,deck+.21,-1.76],[s*.47,deck+.21,-1.76]],'#24313f');
      panel([[-.86,deck+.21,-1.93],[.86,deck+.21,-1.93],[.86,deck+.24,-1.69],[-.86,deck+.24,-1.69]],'#657d95');
    }
  }

  clipCarFace(points) {
    const clipped=[];
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length];
      const aDepth=this.depth(a[0],a[2]);
      const bDepth=this.depth(b[0],b[2]);
      if(aDepth>=this.near) clipped.push(a);
      if((aDepth>=this.near)!==(bDepth>=this.near)){
        const t=(this.near-aDepth)/(bDepth-aDepth);
        clipped.push(a.map((value,index)=>value+t*(b[index]-value)));
      }
    }
    return clipped;
  }

  glazeCabin(sharp,ultra=false) {
    const c=this.ctx,w=this.w,h=this.h;
    const top=h*.117,base=h*.776;
    const upper=w*.076,lower=w*.026;
    const frame=[[[upper,top],[w-upper,top],[w-lower,base],[lower,base]],
      [[0,top],[upper,top],[lower,base],[0,base]],
      [[w-upper,top],[w,top],[w,base],[w-lower,base]]];
    if(!ultra) frame.forEach((points,i)=>{
      c.save();
      c.beginPath();
      points.forEach(([x,y],j)=>j?c.lineTo(x,y):c.moveTo(x,y));
      c.closePath();c.clip();
      const offset=i===0?.48:i===1?1.6:-1.6;
      if(!sharp) c.drawImage(c.canvas,0,0,c.canvas.width,c.canvas.height,offset,.28,w,h);
      const tint=c.createLinearGradient(0,top,0,h*.78);
      tint.addColorStop(0,'#14253c40');
      tint.addColorStop(.30,i===0?'#11223004':'#2239582c');
      tint.addColorStop(1,i===0?'#172d380e':'#274f5b44');
      c.fillStyle=tint;c.fillRect(0,top,w,h*.78);
      c.restore();
    });
    const lining=c.createLinearGradient(0,0,0,top*1.5);
    lining.addColorStop(0,'#090d15');lining.addColorStop(1,'#202733');
    this.polygon([[0,0],[w,0],[w,top*1.10],[w*.79,top*.93],
      [w*.50,top*.83],[w*.21,top*.93],[0,top*1.1]],lining);
    c.save();c.lineJoin='round';c.lineCap='round';
    for(const side of [-1,1]) {
      const isLeft=side<0;
      const rear=isLeft?0:w;
      const a=isLeft?upper:w-upper,b=isLeft?lower:w-lower;
      const width=Math.min(w*.027,h*.038);
      c.strokeStyle='#313945';c.lineWidth=width*.26;
      c.beginPath();c.moveTo(rear,top);c.lineTo(a,top);
      c.lineTo(b,base);c.lineTo(rear,base);c.stroke();
      c.strokeStyle='#161d28';c.lineWidth=width;
      c.beginPath();c.moveTo(a,top);c.quadraticCurveTo((a+b)*.5-side*w*.008,h*.43,b,base);c.stroke();
      c.strokeStyle='#313b49';c.lineWidth=Math.max(1,width*.1);
      c.beginPath();c.moveTo(a-side*width*.35,top);
      c.lineTo(b-side*width*.35,base);c.stroke();
    }
    c.restore();
  }

  dash(drive,options,ultra=false) {
    const c=this.ctx,w=this.w,h=this.h;
    if(!ultra) {
      this.cockpitDisplay??=createCockpitDisplays(this.accent);
      this.cockpitDisplay.update(drive,options.mode==='menu' ? 850 : options.rpm);
    }
    const cabin='#2f81a7';
    const dash=c.createLinearGradient(0,h*.7,0,h);
    dash.addColorStop(0,'#272f3b');dash.addColorStop(.26,'#10141c');dash.addColorStop(.76,'#080b11');dash.addColorStop(1,'#04060a');
    this.polygon([[0,h],[0,h*.756],[w*.18,h*.735],[w*.36,h*.71],[w*.77,h*.724],[w*.913,h*.712],[w,h*.694],[w,h]],dash);
    if(!ultra) {
      c.save();
      c.clip();
      c.globalCompositeOperation='screen';
      for(const x of [.17,.70,.98]) this.glow(w*x,h*.792,h*.20,cabin+'81',.37);
      const lamp=drive.distance%48;
      const lampDistance=Math.min(lamp,48-lamp);
      const warmth=Math.round(Math.exp(-lampDistance*lampDistance/165)*64);
      this.glow(w*.47,h*.71,w*.43,'#acdffc'+warmth.toString(16).padStart(2,'0'),.23);
      c.restore();
      const litColor=c.createLinearGradient(0,h*.75,0,h*.83);
      litColor.addColorStop(0,cabin);litColor.addColorStop(.55,'#acdffc');litColor.addColorStop(1,cabin);
      c.strokeStyle=litColor;c.lineWidth=Math.max(1,h*.0041);
      c.shadowColor=cabin;c.shadowBlur=h*.015;
      c.beginPath();c.moveTo(0,h*.788);c.bezierCurveTo(w*.43,h*.728,w*.77,h*.779,w,h*.746);c.stroke();c.shadowBlur=0;
    }
    const clusterW=Math.min(.23*w,.26*h);
    const clusterCenter=w*.405,clusterY=h*.735;
    const clusterX=clusterCenter-clusterW/2;
    this.polygon([[clusterX-15,clusterY+4],[clusterX-7,clusterY-10],[clusterX+clusterW+8,clusterY-10],
      [clusterX+clusterW+17,clusterY+5],[clusterX+clusterW+8,clusterY+clusterW*.415+5],
      [clusterX-7,clusterY+clusterW*.415+5]],'#0b121c');
    if(ultra) {
      const rpm=options.rpm;
      const top=clusterY+clusterW*.068, bar=clusterW*.54;
      c.fillStyle='#2b4054';
      c.fillRect(clusterCenter-bar*.5,top,bar,Math.max(2,clusterW*.02));
      c.fillStyle=rpm>=REDLINE_RPM?'#ff657a':this.accent;
      c.fillRect(clusterCenter-bar*.5,top,bar*clamp(rpm/REDLINE_RPM,0,1),Math.max(2,clusterW*.02));
      c.fillStyle='#ecf5ff';c.textAlign='center';c.font='600 '+Math.round(clusterW*.13)+'px system-ui';
      c.fillText(speedInMph(drive.speed),clusterCenter-clusterW*.07,clusterY+clusterW*.245);
      c.fillText(drive.gear,clusterCenter+clusterW*.27,clusterY+clusterW*.245);
    } else {
      c.drawImage(this.cockpitDisplay.driverCanvas,clusterX,clusterY,clusterW,clusterW*.415);

      const screenW=Math.min(w*.17,h*.128),screenH=screenW*1.36;
      const screenX=w*.65-screenW/2,screenY=h*.777;
      c.fillStyle='#657786';c.fillRect(screenX-2,screenY-2,screenW+4,screenH+4);
      c.drawImage(this.cockpitDisplay.consoleCanvas,screenX,screenY,screenW,screenH);
    }
    const wheelScale=.86/(.86+COCKPIT_PULLBACK);
    const radius=Math.min(w*.188,h*.188)*wheelScale;
    const wheelCenterY=clusterY+clusterW*.435;
    c.save();
    c.translate(clusterCenter,wheelCenterY);
    c.rotate(-options.wheelAngle);
    c.strokeStyle='#222d3a';c.lineWidth=radius*.24;
    c.beginPath();c.ellipse(0,0,radius,radius*.94,0,Math.PI*.78,Math.PI*2.22);c.closePath();c.stroke();
    c.strokeStyle='#536476';c.lineWidth=radius*.037;c.stroke();
    c.fillStyle='#36485b';c.fillRect(-radius*.94,-radius*.085,radius*1.88,radius*.16);
    c.fillRect(-radius*.11,0,radius*.22,radius*.65);
    c.fillStyle='#17202c';
    c.beginPath();c.ellipse(0,0,radius*.30,radius*.23,0,0,Math.PI*2);c.fill();
    c.fillStyle=this.accent;
    c.fillRect(-radius*.06,-radius*.98,radius*.12,radius*.085);
    c.restore();
    c.textAlign='start';
  }
}
