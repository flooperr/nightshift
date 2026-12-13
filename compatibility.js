import { BLOCK,buildBlock,crossing } from './districts.js';
import { cabinExposure, reflectedLight } from './illumination.js';
import { landscape } from './landscape.js';
import { clamp, ease, trafficBlinker, BARRIER_FACE, MAX_SPEED, PLAYER_CAR_SCALE } from './driving.js';
import { createCockpitDisplays } from './cockpit-displays.js';
import { cockpitFov, driverFraming, DRIVER_HEIGHT, DOWN_SLOPE, DRIVER_SEAT_X } from './cockpit-camera.js';
import { TRAFFIC_MODELS, SPORT_INDEX, trafficModel, TRAFFIC_ANGLES, trafficView } from './traffic-visuals.js';
import { FORK_DISTANCE, ROUTE_SIGNS, routeFrame } from './route.js';
import { makeExitSign } from './route-signs.js';
import { cashRampsNear, RAMP_HALF_WIDTH, rampCenter, rampEntrance, rampSign, freewayPoleX } from './cash-run.js';

let trafficAtlas,sportAtlas,sharedPavement;
const flares=new Map();
const rand=n=>((Math.sin(n*127.1+29.7)*43758.5453)%1+1)%1;
export const palette=['#657f9b','#784f65','#a1aab6','#547484','#7b7167','#59737a','#527f76','#685b83'];
const shade=(color,k)=>{
  const n=parseInt(color.slice(1),16);
  return `rgb(${(n>>16)*k|0},${((n>>8)&255)*k|0},${(n&255)*k|0})`;
};

export class CompatibilityWorld {
  constructor(canvas, redraw) {
    this.redraw=redraw;
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d');
    if(!this.ctx) throw new Error('Canvas rendering is unavailable.');
    this.accent=getComputedStyle(canvas).getPropertyValue('--accent').trim();
    this.kick=0;
    this.eye=0;
    this.cameraSteer=0;
    this.pavement=sharedPavement??=this.newImage();
    if(!this.pavement.src)this.pavement.src=globalThis.NIGHTSHIFT_CABIN?.pavement ??
      new URL('./assets/pavement.webp',document.baseURI).href;
    this.exitSigns=new Map();
    this.cashSigns=new Map();
    this.resize();
  }

  // Ultra Low stops animating while the menu is open. Request one redraw
  // when each image becomes available, including on the first cold load.
  newImage() {
    const image=new Image();
    if(this.redraw) image.addEventListener('load',this.redraw,{once:true});
    return image;
  }

  setQuality(quality) {
    if(this.quality===quality) return;
    this.quality=quality;
    this.resize();
  }

  resize() {
    // Lower modes draw fewer details (see draw); they keep native resolution.
    const limit={ultra:1,performance:1,balanced:1.25,high:1.65}[this.quality]??1.25;
    this.trimCache=null;
    this.w=this.canvas.clientWidth||innerWidth;
    this.h=this.canvas.clientHeight||innerHeight;
    const dpr=Math.min(devicePixelRatio,limit);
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
    if(this.quality==='ultra'||r<2||!Number.isFinite(r)) return;
    const c=this.ctx;
    if(!flares.has(color)){
      const tile=document.createElement('canvas');
      tile.width=tile.height=96;
      const ctx=tile.getContext('2d');
      const g=ctx.createRadialGradient(48,48,0,48,48,48);
      g.addColorStop(0,color);g.addColorStop(1,'transparent');
      ctx.fillStyle=g;
      ctx.fillRect(0,0,96,96);
      flares.set(color,tile);
    }
    c.drawImage(flares.get(color),x-r,y-r*stretch,2*r,2*r*stretch);
  }

  draw(drive,options,dt,time) {
    const menu=options.mode==='menu';
    const ultra=options.graphics==='ultra';
    const sharp=ultra || drive.runMode==='online' || options.graphics==='performance';
    const c=this.ctx,w=this.w,h=this.h;
    const speed=drive.speed/MAX_SPEED;
    this.routeDistance=drive.distance;
    this.route=routeFrame(drive.distance);
    this.kick=Math.max(0,this.kick-dt*1.25);
    this.cameraCos=Math.cos(options.viewHeading);
    this.cameraSin=Math.sin(options.viewHeading);
    const seatCos=Math.cos(drive.heading),seatSin=Math.sin(drive.heading);
    const seatX=drive.x+DRIVER_SEAT_X*seatCos-.30*seatSin;
    this.eye=ease(this.eye,seatX,options.snap?1000:8,dt);
    this.eyeHeight=DRIVER_HEIGHT;
    this.cameraBack=.30*seatCos+DRIVER_SEAT_X*seatSin;
    const fov=cockpitFov(speed,options.driveMotion,options.motionScale);
    this.fov=options.snap ? fov : ease(this.fov??fov,fov,5.6,dt);
    this.lens=h/(2*Math.tan(this.fov*Math.PI/360));
    this.framing=driverFraming(this.fov,w/h,options.lookDown);
    this.horizon=h*(this.framing.origin+this.framing.focal*(-DOWN_SLOPE+options.driveMotion*.16/22))+Math.sin(time*58)*this.kick*17*options.motionScale;
    const steerTarget=menu ? 0 : clamp(drive.vx,-10,10);
    this.cameraSteer=options.snap ? steerTarget : ease(this.cameraSteer,steerTarget,7,dt);
    this.vanish=w*.5-this.cameraSteer*.3;
    // Skip the lower framebuffer hidden behind the opaque console.
    c.save();
    c.beginPath();
    c.rect(0,0,w,Math.max(0,h*(this.framing.origin+.51*this.framing.scale)));
    c.clip();
    this.drawSky(drive,ultra);
    const ground=c.createLinearGradient(0,this.horizon,0,this.horizon+.08*h);
    ground.addColorStop(0,'#11191b');ground.addColorStop(.55,'#1f2624');ground.addColorStop(1,'#111616');
    c.fillStyle=ground;c.fillRect(0,this.horizon+4,w,h-this.horizon);
    const asphalt=c.createLinearGradient(0,this.horizon,0,h);
    asphalt.addColorStop(0,'#3f4954');asphalt.addColorStop(.30,'#242b34');asphalt.addColorStop(1,'#10161b');
    const distance=drive.distance;
    const ramps=drive.cashRun?cashRampsNear(distance):[];
    this.drawBranch(distance,ultra?36:18);
    const roadStep=ultra?28:12, roadEnd=ultra?455:690;
    for(let z=2;z<roadEnd;z+=roadStep) this.quad(-10.8,10.8,0,z,z+roadStep+.2,asphalt);
    this.drawPavement(distance,ultra);
    if(!ultra)this.drawSurfaceDetail(drive);
    this.drawCashRoad(distance,ramps);
    const start=2;
    for(const s of [-1,1]){
      const wallEnd=ultra?448:610, wallStep=ultra?22:14;
      for(let z=start;z<wallEnd;z+=wallStep) {
        const end=z+wallStep+.2;
        this.quad(s*9.21,s*9.32,.018,z,end,s<0?'#bf923d':'#979b98');
        if(s===1 && rampEntrance(ramps,distance+z+7)) continue;
        const wall=s*BARRIER_FACE;
        const A=this.at(wall,.53,z),B=this.at(wall,.53,end);
        const shadeWall=(color,min)=>{
          if(z>100||ultra)return shade(color,.76);
          const gradient=c.createLinearGradient(A[0],A[1],B[0],B[1]);
          for(const t of [0,.25,.5,.75,1]){
            const station=distance+z*end/(end+(z-end)*t);
            const power=.5+.5*Math.cos(station*Math.PI/24);
            gradient.addColorStop(t,shade(color,min+(1-min)*power));
          }
          return gradient;
        };
        this.quad(wall,wall+s*.28,.53,z,end,shadeWall('#868582',.65));
        this.polygon([this.at(wall,0,z),A,B,this.at(wall,0,end)],shadeWall('#555559',.54));
      }
    }
    for(const side of [-1,1]){
      for(let station=12-distance%12;station<180;station+=12){
        if(station<2 || side===1&&rampEntrance(ramps,distance+station))continue;
        const [x,y,k]=this.at(side*BARRIER_FACE,.4,station);
        c.fillStyle=side<0?'#efba62':'#eee1cd';
        c.fillRect(x,y,Math.max(1,.065*k),Math.max(1,.064*k));
      }
    }
    const shift=distance%13.2;
    for(let j=ultra?33:43;j>=0;j--){
      const z=j*13.2-shift;
      if(z+3.55<start) continue;
      for(const x of [-5.475,-1.825,1.825,5.475]){
        const albedo=rand(Math.round((distance+z)/13.2)*41+x);
        const tint=z>110?'#798088':shade('#cececb',.72+.17*albedo);
        this.quad(x-.057,x+.057,.015,Math.max(start,z),z+3.55,tint);
        if(z<91){
          const [rx,ry,k]=this.at(x,.02,z+5.1);
          c.fillStyle='#191c21';
          c.fillRect(rx-.069*k,ry,.14*k,Math.max(1,.026*k));
          c.fillStyle='#f1ead2';
          c.fillRect(rx-.05*k,ry-1,Math.max(1,.10*k),Math.max(1,.011*k));
        }
      }
    }

    for(let i=ultra?7:13;i>=0;i--){
      const z=i*48-distance%48;
      if(z<start+1) continue;
      for(const s of [-1,1]){
        const pole=freewayPoleX(s,ramps,distance+z);
        const [x,y,k]=this.at(s*9.15,.04,z);
        if(!ultra) {
          this.glow(x,y,Math.min(225,k*6.3),'#ffdfad38',.18);
          this.glow(x,y,Math.min(132,k*3.4),'#ffddb02b',.22);
        }
        const [px,py]=this.at(pole,6.1,z);
        const [bx,by]=this.at(pole,0,z);
        const [lx,ly]=this.at(s*9.22,6.1,z);
        c.strokeStyle='#434649';c.lineWidth=clamp(k*.095,1,7);
        c.beginPath();c.moveTo(bx,by);c.lineTo(px,py);c.lineTo(lx,ly);c.stroke();
        if(!ultra) {
          this.glow(lx,ly,k*2.3,'#ffdeaa36',.87);
          this.glow(lx,ly,k*.71,'#fff1ceaa',.72);
        }
        c.fillStyle='#fff4db';c.fillRect(lx-k*.25,ly-k*.048,k*.50,Math.max(1,k*.096));
      }
    }
    this.drawCrossings(distance,drive.cashRun);
    this.drawRoute(distance);
    this.drawCashSigns(distance,ramps);
    const cars=drive.traffic.filter(car=>car.s>start+4&&car.s<405)
      .map(car=>({x:car.x,z:car.s+(menu?-13:0),vx:car.vx,kind:trafficModel(car),
        scale:car.isFriend ? PLAYER_CAR_SCALE : 1,palette:car.color??palette[car.i%palette.length],blinker:trafficBlinker(car),braking:car.braking,sharp}));
    cars.sort((a,b)=>b.z-a.z).forEach(car=>this.car(car));
    c.strokeStyle='#a9c7ee1e';c.lineWidth=.65;
    c.beginPath();
    for(let i=0;i<(ultra?0:24);i++){
      const a=(rand(i*2)+time*(.15+speed*.9))%1;
      const x=(rand(i)+a*.11)*w;
      const y=a*h;
      c.moveTo(x,y);c.lineTo(x+3+speed*5,y+5+a*11);
    }
    c.stroke();
    this.glazeCabin(sharp,ultra);
    c.restore();
    this.dash(drive,options,ultra);
  }

  drawSky(drive,ultra) {
    const c=this.ctx,w=this.w,h=this.h;
    c.fillStyle='#0b1928';c.fillRect(0,0,w,Math.max(0,this.horizon+5));
    if(this.horizon<0) return;
    if(!this.sky){
      this.sky=this.newImage();
      this.sky.src=globalThis.NIGHTSHIFT_CABIN?.sky ??
        new URL('./assets/foothills.png',document.baseURI).href;
    }
    if(this.sky.naturalWidth){
      const width=Math.max(w*1.15,Math.PI*this.lens);
      const height=Math.max(this.horizon*1.1,width/3.42);
      const u=(w-width)*.5-Math.atan2(this.cameraSin,this.cameraCos)*width/Math.PI;
      const top=this.horizon-.964*height;
      c.drawImage(this.sky,u,top,width,height);
      // Refract the outer glass without copying the active framebuffer.
      if(!ultra) for(const side of [-1,1]){
        const x=side<0?0:w*.958;
        c.save();c.beginPath();c.rect(x,0,w*.042,h);c.clip();
        c.drawImage(this.sky,u-side*1.3,top+.24,width,height);
        c.restore();
      }
      if(u>0||u+width<w){
        c.save();c.translate(u>0?u:u+width,0);c.scale(-1,1);
        c.drawImage(this.sky,u>0?0:-width,top,width,height);c.restore();
      }
    }
    const distance=drive.distance;
    const first=Math.floor(distance/BLOCK);
    this.blocks??=new Map();
    for(const key of this.blocks.keys())if(key<first||key>first+5)this.blocks.delete(key);
    const cutoff=ultra?385:700;
    for(let b=first+Math.ceil(cutoff/BLOCK);b>=first;b--){
      if(this.blocks.get(b)?.cash!==drive.cashRun)
        this.blocks.set(b,{cash:drive.cashRun,items:buildBlock(b,drive.cashRun)});
      for(const o of this.blocks.get(b).items){
        const z=b*BLOCK+o.s-distance;
        if(z<3||z>cutoff)continue;
        const [x,y,k]=this.at(o.x,0,z);
        const width=k*o.w,height=k*o.h;
        if(x+width<0||x-width>w||height<1)continue;
        const img=landscape(o.kind);
        c.globalAlpha=(1-.5*clamp((z+Math.abs(o.x)*.67)/540,0,1))*clamp((cutoff-z)/90,0,1);
        if(o.depth>1){
          const left=x-width*.5,top=y-height;
          const face=o.x<0?.64:.36;
          c.fillStyle='#303845';
          c.fillRect(x-width*.11,top-1.1*k,width*.36,1.3*k);
          c.fillRect(left-k*.15,top-k*.2,width+.3*k,k*.4);
          c.drawImage(img,left,top,width*face,height);
          c.drawImage(img,left+width*face,top,width*(1-face),height);
          c.fillStyle='#060b1480';
          c.fillRect(o.x<0?left:left+width*face,top,width*.64,height);
          if(o.h>27){
            c.fillStyle='#303845';c.fillRect(left+width*.11,top-1.8*k,width*.78,1.8*k);
            c.fillStyle='#9eacbb';c.fillRect(left+width*.11,top-1.9*k,width*.78,.14*k);
            c.fillStyle='#ff765f';c.fillRect(x,top-2*k,1.6,1.6);
          }
        }else c.drawImage(img,x-width/2,y-height*(o.kind==='canopy'?.93:1),width,height);
      }
    }
    c.globalAlpha=1;
  }

  drawCrossings(distance,cash) {
    const first=Math.floor(distance/BLOCK),c=this.ctx;
    for(let i=first+4;i>=first;i--){
      const z=(i+.5)*BLOCK-distance;
      if(z<6||z>580||!crossing(i))continue;
      const strip=(y,a,b,col)=>this.polygon([this.at(-59,y,a),this.at(59,y,a),
        this.at(59,y,b),this.at(-59,y,b)],col);
      const wall=(x,a,b,l,h,col)=>this.polygon([this.at(x,l,a),this.at(x,h,a),
        this.at(x,h,b),this.at(x,l,b)],col);
      const face=(x,w,l,h,d,col)=>this.polygon([this.at(x-w,l,d),this.at(x-w,h,d),
        this.at(x+w,h,d),this.at(x+w,l,d)],col);
      strip(.005,z-7,z+7,'#06091357');
      for(const side of [-1,1]){
        const x=side*(cash&&side>0?48:15);
        for(const a of [-4,1,6]){
          wall(x,z+a-1,z+a+1,0,6.6,'#1c2127');
          face(x,.89,0,6.6,z+a-1,'#343639');
          face(x,1.81,5.6,6.6,z+a-1,'#444444');
        }
      }
      strip(6.5,z-7,z+7,'#161c24');
      face(0,59,6.5,8.88,z-7,'#383c43');
      face(0,59,7.77,8.03,z-7,'#777672');
      face(0,59,6.49,6.76,z-7,'#1b1d22');
      c.strokeStyle='#222731';c.lineWidth=1;
      c.beginPath();
      for(let n=-14;n<=14;n++){
        const [x,y]=this.at(n*2.9,8.88,z-7),[u,v]=this.at(n*2.9,9.87,z-7);
        c.moveTo(x,y);c.lineTo(u,v);
      }
      c.stroke();
      face(0,42,9.82,9.91,z-7,'#292b32');
    }
  }

  // Inverse projection in horizontal strips. Each texture row belongs to
  // a station along the freeway. Match the WebGL world scale and orientation.
  drawPavement(distance,ultra){
    const image=this.pavement,c=this.ctx;
    if(!image.naturalWidth)return;
    const {w,h,lens,horizon,eye,cameraSin:sin,cameraCos:cos}=this;
    const bottom=Math.min(h,h*(this.framing.origin+.326*this.framing.scale));
    const step=ultra?6:this.quality==='performance'?4:2;
    const sy=image.naturalHeight/48, sx=image.naturalWidth/22.7;
    c.save();
    const ground=lens*this.eyeHeight;
    for(let y=Math.max(0,Math.ceil(horizon+ground/55));y<bottom;y+=step){
      const v=y-horizon,depth=ground/(v+.5*step);
      const z=depth/cos-this.cameraBack;
      const center=this.route.point(0,z);
      const roadDepth=-center.z+this.cameraBack;
      const x0=eye+roadDepth*sin/cos-center.x;
      const width=depth*w/lens*cos;
      const start=Math.max(-10.74,x0-width*.5);
      const end=Math.min(10.74,x0+width*.5);
      if(start>=end)continue;
      const size=ground*step/(v*(v+step)*cos);
      const row=sy*(48-((distance+z)%48+48)%48);
      const sh=Math.min(size*sy,2*row,2*(image.height-row));
      if(sh<=0)continue;
      c.globalAlpha=clamp((55-depth)/44,0,.72);
      c.drawImage(image,(start+11.35)*sx,row-sh*.5,(end-start)*sx,sh,
        this.vanish+(start-x0)*w/width,y,(end-start)*w/width,step+.35);
    }
    c.restore();
  }

  drawSurfaceDetail(drive) {
    const distance=drive.distance;
    const c=this.ctx;
    for(const side of [-1,1]){
      for(let z=7;z<=68;z+=6){
        const [x,y,k]=this.at(drive.x+side*.74+Math.sin(drive.heading)*z*.8,.02,z);
        this.glow(x,y,Math.min(340,k*(2.6+z*.108)),'#e1eaff14',.22);
      }
      for(let j=1;j<=6;j++){
        const station=48*j-distance%48;
        const depth=station*DRIVER_HEIGHT/(DRIVER_HEIGHT+6.1);
        if(depth<2) continue;
        const lateral=this.eye+(side*9.22-this.eye)*depth/station;
        const [x,y,k]=this.at(lateral,.01,depth);
        c.save();
        c.translate(x,y);
        c.rotate(-Math.atan((lateral-this.eye)/DRIVER_HEIGHT));
        this.amber??=reflectedLight(255,223,176);
        const radius=Math.min(92,.53*k+7);
        const wet=rand(Math.round((distance+station)/48)*47+side*19);
        c.globalAlpha=(.135+.185*wet)/(1+depth*.052);
        c.globalCompositeOperation='lighter';
        const length=radius*(1.04+.42*wet);
        c.drawImage(this.amber,-radius,-length,radius*2,length*2);
        c.restore();
      }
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
    if(!trafficAtlas) {
      trafficAtlas=this.newImage();
      trafficAtlas.src=globalThis.NIGHTSHIFT_CABIN?.traffic ??
        new URL('./assets/traffic.webp',document.baseURI).href;
    }
    if(kind===SPORT_INDEX&&!sportAtlas){
      sportAtlas=this.newImage();
      sportAtlas.src=globalThis.NIGHTSHIFT_CABIN?.stingray ??
        new URL('./assets/stingray.webp',document.baseURI).href;
    }
    const atlas=kind===SPORT_INDEX?sportAtlas:trafficAtlas;
    if(kind===SPORT_INDEX)color='#ec601e';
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
    // Mirrors keep clipping the player's own body against their near planes.
    // Other traffic gets the same model, badge and lamp layout as WebGL.
    const crossingMirror=rear && this.depth(x,z)<length*scale+1.1;
    if(heading===undefined && !crossingMirror && atlas.naturalWidth) {
      const [rx,ry,rk]=point(0,0,rearFace);
      const [fx,fy,fk]=point(0,0,frontFace);
      const angle=Math.atan2(Math.abs(rx-fx),2*length*k)*180/Math.PI;
      const index=trafficView(rear?180-angle:angle);
      const a=TRAFFIC_ANGLES[index]*Math.PI/180;
      const cosA=Math.abs(Math.cos(a)),sinA=Math.sin(a);
      const nearK=(rear?fk:rk)*scale;
      const size=Math.min(nearK,k*1.38);
      const center=(rx+fx)*.5;
      const ground=(rear?fy:ry);
      const pxWidth=(Math.abs(rx-fx)+2*modelW*size)/(2*length*sinA+2*modelW*cosA);
      const unitW=5.86,unitH=unitW*176/384;
      const spriteW=unitW*pxWidth,spriteH=unitH*size;
      const dir=rx<fx?-1:1;
      const y=ground-(unitH/2+1.08)*size;
      c.save();
      c.translate(center,0);
      if(dir<0) c.scale(-1,1);
      const half=(length*sinA+modelW*cosA)*pxWidth;
      if(this.quality!=='ultra'){
        this.glow(0,ground-.049*size,half*1.31,'#030612cc',.16);
        this.glow(0,ground-.025*size,half*1.09,'#01030aee',.108);
        for(const side of [-1,1]){
          this.glow((length*.59*sinA+side*modelW*.85*cosA)*pxWidth,
            ground-.045*size,.29*size,'#010209fa',.26);
        }
      }else{
        c.fillStyle='#03061091';c.fillRect(-half*.89,ground-.077*size,half*1.78,.096*size);
      }
      const tileWidth=atlas.naturalWidth/TRAFFIC_ANGLES.length;
      const tileHeight=tileWidth*176/384;
      const row=kind===SPORT_INDEX?0:kind*tileHeight;
      // Let traffic cross pools of light without drawing over the road.
      const phase=((this.routeDistance+(rear?-z:z)+24)%48+48)%48-24;
      const lit=Math.exp(-phase*phase/120)*(.24+.76*Math.abs(x)/9.2);
      c.drawImage(atlas,index*tileWidth,row,tileWidth,tileHeight,-spriteW*.5,y,spriteW,spriteH);
      if(!sharp && size>8 && lit>.09){
        c.globalCompositeOperation='lighter';
        c.globalAlpha=.18*lit;
        c.drawImage(atlas,index*tileWidth,row,tileWidth,tileHeight,-spriteW*.5,y,spriteW,spriteH);
      }
      c.restore();
      for(const side of [-1,1]) {
        const turn=blinker===side;
        const lx=center+pxWidth*((rear?-1:1)*dir*length*sinA+side*modelW*(turn?.81:.64)*cosA);
        const ly=ground-size*(deck-(rear?.16:tallLamps?.18:.10)+.053*length*cosA);
        if(!turn && rear) {
          this.glow(lx,ly,size*.37,'#d7e9ff88',.6);
          continue;
        }
        if(!rear && !sharp && size>5) {
          this.red??=reflectedLight(255,43,25);
          c.save();
          c.globalCompositeOperation='lighter';
          c.globalAlpha=braking?.61:.31;
          c.translate(lx,ground+size*.16);
          c.rotate(-Math.atan((lx-this.vanish)/Math.max(1,ground-this.horizon)));
          c.drawImage(this.red,-size*.37,-size*.72,size*.74,size*1.44);
          c.restore();
        }
        this.glow(lx,ly,Math.max(2,size*(turn?.36:braking?.44:.24)),turn?'#ffae34ea':braking?'#ff253ad4':'#fe123f77',.67);
        if(turn||braking||size<22) {
          c.fillStyle=turn?'#ffb32d':braking?'#ff4857':'#ff3e52';
          const width=Math.max(1.5,(turn?.17:.27)*size*cosA);
          if(lamps==='quad' && braking && !turn && size>18){
            for(const offset of [-.17,.055]){
              c.fillRect(lx+(side*offset-.078)*pxWidth*cosA,ly-.023*size,
                Math.max(1,.156*pxWidth*cosA),Math.max(1,size*.041));
            }
          }else c.fillRect(lx-width*.5,ly-Math.max(.5,size*.023),width,Math.max(1,size*(turn?.072:.046)));
        }
      }
      return;
    }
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
    const top=0,base=Math.max(1,h*(this.framing.origin+this.framing.scale*.32));
    const upper=w*.076,lower=w*.026;
    const frame=[[[upper,top],[w-upper,top],[w-lower,base],[lower,base]],
      [[0,top],[upper,top],[lower,base],[0,base]],
      [[w-upper,top],[w,top],[w,base],[w-lower,base]]];
    if(!ultra) frame.forEach((points,i)=>{
      c.save();
      c.beginPath();
      points.forEach(([x,y],j)=>j?c.lineTo(x,y):c.moveTo(x,y));
      c.closePath();c.clip();
      const tint=c.createLinearGradient(0,top,0,h*.78);
      tint.addColorStop(0,'#18223430');
      tint.addColorStop(.30,i===0?'#11223004':'#2239582c');
      tint.addColorStop(1,i===0?'#17243108':'#29354129');
      c.fillStyle=tint;c.fillRect(0,top,w,h*.78);
      c.restore();
    });
  }

  // Camera-space dimensions are in meters divided by distance to the eye.
  // The plate covers x = ±1.8 and vertical positions from -.48 to 1.68.
  dash(drive,options,ultra=false) {
    if(!this.layers) {
      this.layers=['fascia','wheel','fasciaLamp','wheelLamp'].map(name=>{
        const image=this.newImage();
        image.src=globalThis.NIGHTSHIFT_CABIN?.[name] ??
          new URL('./assets/'+name+'.webp',document.baseURI).href;
        return image;
      });
    }
    const c=this.ctx, w=this.w, h=this.h;
    const [trim,rim,warmTrim,warmRim]=this.layers;
    const light=warmTrim.naturalWidth && warmRim.naturalWidth ?
      cabinExposure(drive.distance,drive.x,0,drive.runMode==='mountain').light:0;
    const scale=h*this.framing.scale,origin=h*this.framing.origin;
    const center=w*.5,tx=center-1.8*scale,ty=origin-.48*scale;
    if(!trim.naturalWidth||!rim.naturalWidth) {
      c.fillStyle='#0d121d';
      c.fillRect(0,origin+.285*scale,w,h);
      return;
    }
    this.cockpitDisplay??=createCockpitDisplays(this.accent);
    this.cockpitDisplay.update(drive,options.mode==='menu'?850:options.rpm);
    const {driverCanvas,consoleCanvas}=this.cockpitDisplay;
    c.save();
    c.fillStyle='#070911';
    c.fillRect(0,origin+1.61*scale,w,h);
    if(ty>0) c.fillRect(0,0,w,ty+1);
    // The fascia moves only when looking down. Pre-scale it once at the
    // actual display resolution and reuse the visible area at speed.
    if(!this.trimCache || this.trimCache.width!==this.canvas.width ||
        this.trimCache.height!==this.canvas.height){
      this.trimCache={width:this.canvas.width,height:this.canvas.height,top:ty,plates:[]};
    }
    const cache=this.trimCache;
    const plate=(image,slot)=>{
      if(ty===cache.top) {
        if(!cache.plates[slot]){
          const layer=cache.plates[slot]=document.createElement('canvas');
          layer.width=cache.width; layer.height=cache.height;
          const cached=layer.getContext('2d');
          cached.scale(cache.width/w,cache.height/h);
          cached.drawImage(image,tx,ty,3.6*scale,2.16*scale);
        }
        c.drawImage(cache.plates[slot],0,0,w,h);
      } else c.drawImage(image,tx,ty,3.6*scale,2.16*scale);
      if(tx>0) {
        c.drawImage(image,0,0,4,image.height,0,ty,tx+1,2.16*scale);
        c.drawImage(image,image.width-4,0,4,image.height,w-tx-1,ty,tx+1,2.16*scale);
      }
    };
    plate(trim,0);
    if(light>.004){c.globalAlpha=light;plate(warmTrim,1);}
    c.globalAlpha=.9;
    const cx=center-.218/1.109*scale;
    c.drawImage(driverCanvas,cx-.171*scale,origin+.294*scale,.342*scale,.141*scale);
    c.save();
    c.translate(center+.161*scale,origin+.368*scale);
    c.transform(1,0,.094,1,0,0);
    c.drawImage(consoleCanvas,0,0,.264*scale,.337*scale);
    c.restore();
    c.globalAlpha=1;
    const hub=origin+.516*scale;
    if(!ultra) this.glow(cx,hub,.33*scale,'#00000092',.32);
    c.save();
    c.translate(cx,hub);
    c.rotate(-options.wheelAngle);
    c.drawImage(rim,-.295*scale,-.295*scale,.59*scale,.59*scale);
    if(light>.004){
      c.globalAlpha=light;
      c.drawImage(warmRim,-.295*scale,-.295*scale,.59*scale,.59*scale);
    }
    c.restore();
    c.restore();
  }
}
