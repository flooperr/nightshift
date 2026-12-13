import { LANE, BARRIER_FACE, trafficBlinker, PLAYER_CAR_SCALE } from './driving.js';
import { CompatibilityWorld, palette } from './compatibility.js';
import { routeFrame } from './route.js';
import { trafficModel } from './traffic-visuals.js';

const WIDTH = 360;
const HEIGHT = 148;
const HORIZON = 46;
const ROAD_EDGE = LANE * 2.5;
export class RearMirror extends CompatibilityWorld {
  constructor(canvas, side) {
    super(canvas);
    this.lastFrame = -Infinity;
    this.near = .35;
    this.side = side;
  }

  resize() {
    this.canvas.width = WIDTH;
    this.canvas.height = HEIGHT;
  }

  depth(x,z) {
    const point=this.route.point(x,-z);
    return (point.z-this.eyeZ)*this.cos+(point.x-this.eye)*this.sin;
  }

  at(x,y,z) {
    const point=this.route.point(x,-z);
    const forward=(point.z-this.eyeZ)*this.cos+(point.x-this.eye)*this.sin;
    const scale = 195/Math.max(this.near,forward);
    const side = (point.x-this.eye)*this.cos - (point.z-this.eyeZ)*this.sin;
    return [WIDTH*.5+side*scale,HORIZON+(1.17-y)*scale,scale];
  }

  draw(drive, time, force, hz=30) {
    const ctx = this.ctx;
    if (!ctx || (!force && time - this.lastFrame < 1/hz)) return;
    this.lastFrame = time;
    this.routeDistance=drive.distance;
    this.route = routeFrame(drive.distance);
    const yaw = -drive.heading;
    const angle = this.side*.35 + yaw;
    this.cos = Math.cos(angle);
    this.sin = Math.sin(angle);
    this.eye = drive.x + this.side*.94*Math.cos(yaw) - .86*Math.sin(yaw);
    this.eyeZ = -.86*Math.cos(yaw) - this.side*.94*Math.sin(yaw);
    const strip = (left,right,near,far,color) => this.quad(left,right,0,near,far,color);

    const sky = ctx.createLinearGradient(0,0,0,HORIZON);
    sky.addColorStop(0,'#101b30');
    sky.addColorStop(1,'#42536a');
    ctx.fillStyle = sky;
    ctx.fillRect(0,0,WIDTH,HORIZON+1);
    ctx.fillStyle = '#0d1420';
    ctx.fillRect(0,HORIZON,WIDTH,HEIGHT-HORIZON);
    for(let far=220;far>2;far-=12) {
      const near=Math.max(2,far-12);
      strip(-ROAD_EDGE-1.45,ROAD_EDGE+1.45,near,far,'#222e3e');
      strip(-ROAD_EDGE,ROAD_EDGE,near,far,'#313b4c');
      for(const side of [-1,1]) {
        const edge=side*ROAD_EDGE,rail=side*BARRIER_FACE;
        strip(edge-.055,edge+.055,near,far,'#aab7c3');
        this.polygon([this.at(rail,0,near),this.at(rail,0,far),
          this.at(rail,.53,far),this.at(rail,.53,near)],'#465167');
      }
    }
    // Lamp positions and color temperature match the forward view.
    for(let z=drive.distance%48;z<216;z+=48) {
      if(z<2)continue;
      for(const side of [-1,1]){
        const [x,y,k]=this.at(side*9.22,6.1,z);
        const [u,v]=this.at(side*9.22,0,z);
        this.glow(u,v,5*k,'#ffdfad34',.2);
        this.glow(x,y,1.7*k,'#ffe0b173',.84);
        ctx.fillStyle='#fff0de';
        ctx.fillRect(x-.25*k,y,Math.max(1,.5*k),1);
      }
    }
    const dashLength = 13.2;
    const shift = drive.distance % dashLength;
    for (let n=14;n>=-1;n--) {
      const start = n*dashLength+shift;
      if (start+3.55<=2) continue;
      for (const lane of [-1.5,-.5,.5,1.5]) {
        const x = lane*LANE;
        strip(x-.048,x+.048,Math.max(2,start),start+3.55,start<50?'#abb7c6':'#64768a');
      }
    }

    const cars = drive.traffic.filter(car => this.depth(car.x,-car.s)>-2.8)
      .sort((a,b)=>this.depth(b.x,-b.s)-this.depth(a.x,-a.s));
    for(const car of cars){
      this.car({x:car.x,z:-car.s,vx:car.vx,kind:trafficModel(car),
        scale:car.isFriend ? PLAYER_CAR_SCALE : 1,palette:car.color??palette[car.i%palette.length],blinker:trafficBlinker(car),rear:true});
    }
    this.car({x:drive.x,z:0,vx:drive.vx,kind:0,palette:'#b3c1cc',scale:PLAYER_CAR_SCALE,rear:true,heading:drive.heading});
  }
}
