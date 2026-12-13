import { mphToMetersPerSecond } from './units.js';
import { GEAR_SPEED_LIMITS, gearForSpeed, throttleAcceleration } from './transmission.js';
import { advanceOnRoute, routeCurvature, routeHeading, ROUTE_LENGTH } from './route.js';
import { CASH_RAMPS, CASH_RULES, COLLISION_LIMIT, RAMP_ENTRY_X, RAMP_HALF_WIDTH, rampCenter, rampEntrance, runEarnings } from './cash-run.js';

export const LANE = 3.65;
export const laneX = lane => (lane - 2) * LANE;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const ease = (value, target, rate, dt) => target + (value - target) * Math.exp(-rate * dt);
export const MAX_TRAFFIC_COUNT = 120;
export const ONLINE_TICK = 1/60;
export const ONLINE_DRIVE_FIELDS = [
  'x','distance','vx','speed','lateralSlope','acceleration','gear','manualShiftTime','end',
  'steerDirection','steerTime','barrierSide','grace',
];
export const PLAYER_CAR_SCALE = .88;
export const MAX_SPEED = mphToMetersPerSecond(150);
// The secret code raises the cap (offline runs only).
export const UNLOCKED_SPEED = mphToMetersPerSecond(210);
const STEERING_REFERENCE_SPEED = 96;
export const BARRIER_FACE = 9.55;
const BARRIER_OFFSET = BARRIER_FACE - .91;
// Mountain mode: pure grip. The car follows the wheel exactly, limited only by
// full steering lock and by how much cornering force the tires can hold.
export const MOUNTAIN_RAIL = 4.35;
export const MOUNTAIN_LANE = 1.8;
const MOUNTAIN_EDGE = MOUNTAIN_RAIL - .82;
export const MOUNTAIN_LOCK = 1/5.2;
export const MOUNTAIN_GRIP = 19.5;
// The wheel turns in quickly at parking speeds and a little more calmly at
// speed, and unwinds faster than it turns in so the car settles crisply.
const MOUNTAIN_TURN_IN = [13, 9];
const MOUNTAIN_UNWIND = 15;
const FULL_STEERING_SPEED = mphToMetersPerSecond(80);
const MIN_PASS_SPEED = 13;
const PLAYER_HALF_WIDTH_REDUCTION = .91 * (1 - PLAYER_CAR_SCALE);
const PLAYER_HALF_LENGTH_REDUCTION = 2.25 * (1 - PLAYER_CAR_SCALE);
const TRAFFIC_CONTACT_WIDTH = 1.82 - PLAYER_HALF_WIDTH_REDUCTION;
const TRAFFIC_CONTACT_LENGTH = 4.5 - PLAYER_HALF_LENGTH_REDUCTION;
const TIGHT_PASS_CLEARANCE = .86;
const NEAR_MISS_CLEARANCE = 2.04;
const SIGNAL_LEAD = 1.1;
const MERGE_DURATION = 3.2;
const REAR_TRAFFIC_LIMIT = -108;
const MANUAL_OVERRIDE_SECONDS = 5;
const CRUISE_MIN = mphToMetersPerSecond(70);
const CRUISE_MAX = mphToMetersPerSecond(92);
const FAST_CRUISE_MIN = mphToMetersPerSecond(100);
const FAST_CRUISE_MAX = mphToMetersPerSecond(130);
const FAST_TRAFFIC_SHARE = .065;
const DENSE_CRUISE_MIN = mphToMetersPerSecond(40);
const DENSE_CRUISE_MAX = mphToMetersPerSecond(62);
const STAGGER_START = 14;
const STAGGER_END = 17;
const STAGGER_SPEED = mphToMetersPerSecond(15);
const FALL_BACK_SPEED = mphToMetersPerSecond(5);
const TRAFFIC_BRAKE = 3.2;
const TRAFFIC_ACCEL = 2.4;
export function trafficMergeProgress(time) {
  const t=clamp((time-SIGNAL_LEAD)/MERGE_DURATION,0,1);
  return t ** 3 * (10 + t * (6 * t - 15));
}

// A driver's preferred line and the time between corrections stay individual.
// Smooth, irregular targets keep the body inside the lane even on wide SUVs.
// The clock also travels with room snapshots, so clients can predict the same arc.
function variation(seed) {
  seed = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
  seed = Math.imul(seed ^ (seed >>> 15), 0x846ca68b);
  return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
}

export function laneDrift(car, seconds=0) {
  if(car.driftTime===undefined) return 0; // Older room servers hold lane center.
  const key=Math.imul(car.i+1,7919)+Math.imul(car.generation,104729);
  const bias=(variation(key)-.5)*.27;
  const reach=.16+.12*variation(key+1);
  const phase=(car.driftTime+seconds)/(2.25+1.65*variation(key+2));
  const n=Math.floor(phase), t=phase-n;
  const a=variation(key+31*n+3), b=variation(key+31*(n+1)+3);
  const blend=t*t*t*(10+t*(6*t-15));
  // Most corrections cross the preferred line, with some shorter holds.
  const offset=(n%2===0?1:-1)*((a-.15)*(1-blend)-(b-.15)*blend);
  return bias+reach*offset+.034*Math.sin(phase*5.3+key%17);
}

const adjacent = (a,b) => Math.abs(a.x-b.x)>2.5 && Math.abs(a.x-b.x)<5.4;

function trafficSpeedRange(fast, congestion) {
  const low = fast ? FAST_CRUISE_MIN : CRUISE_MIN;
  const high = fast ? FAST_CRUISE_MAX : CRUISE_MAX;
  return [low+(DENSE_CRUISE_MIN-low)*congestion,high+(DENSE_CRUISE_MAX-high)*congestion];
}

function trafficCount(density) {
  if(density<=50) return Math.round(35*density/50);
  return 35+Math.round((MAX_TRAFFIC_COUNT-35)*((density-50)/50)**1.85);
}

export function trafficBlinker(car) {
  if(car.blinker!==undefined) return car.blinker;
  return car.mergeTime % .68 < .34 ? Math.sign(car.nextLane - car.lane) : 0;
}

export class Drive {
  constructor(random = Math.random) {
    this.random = random;
    this.topSpeed = MAX_SPEED;
    this.reset();
  }

  reset(trafficDensity=this.trafficDensity??50,runMode='casual',{manual=false}={}) {
    this.runMode=runMode;
    // Full manual is offered on the mountain stage.
    this.manualOnly=runMode==='mountain' && manual;
    this.cashRules=CASH_RULES.get(runMode);
    this.ramp=null;
    this.collisions=0;
    this.rampPayout=0;
    this.payout=0;
    this.x = 0;
    this.vx = 0;
    this.lateralSlope = 0;
    this.barrierSide = 0;
    this.steerDirection = 0;
    this.steerTime = 0;
    this.wheel = 0;
    this.yaw = 0;
    this.runTime = 0;
    this.speed = 0;
    this.acceleration = 0;
    this.gear = 1;
    this.manualShiftTime = 0;
    this.distance = 0;
    this.score = 0;
    this.combo = 0;
    this.comboTime = 0;
    this.grace = 0;
    this.end = '';
    this.events = [];
    this.trafficDensity = this.cashRules?.density??clamp(Math.round(trafficDensity),0,100);
    this.nextTrafficId = 0;
    this.trafficTime = 0;
    this.traffic = [];
    this.staggeredPairs = [];
    if (this.mountain) {
      this.x = MOUNTAIN_LANE;
      return;
    }
    const opening = [1, 3, 0, 4, 2];
    const count = trafficCount(this.trafficDensity);
    const spacing=489.6/Math.max(1,count-1);
    const jitter=Math.min(8,spacing*.36);
    for(let i=0;i<count;i++) this.addTraffic(40+i*spacing+this.between(-jitter,jitter),opening[i]);
    // The opening grid is populated rear to front. Match faster cars to
    // their available braking distance once their leaders exist.
    const leaders=[];
    for(let i=count-1;i>=0;i--) {
      const car=this.traffic[i], lead=leaders[car.lane];
      if(lead) {
        const limit=lead.speed+Math.sqrt(2*TRAFFIC_BRAKE*Math.max(0,lead.s-car.s-10));
        if(car.speed>limit) car.speed=Math.min(limit,trafficSpeedRange(false,this.congestion)[1]);
      }
      leaders[car.lane]=car;
    }
  }

  between(a, b) { return a + this.random() * (b - a); }

  setTrafficDensity(percent) {
    const density = clamp(Math.round(percent),0,100);
    if(this.cashRun || this.mountain || density===this.trafficDensity) return;
    this.trafficDensity = density;
    const count = trafficCount(density);
    if(this.traffic.length>count) {
      const closest = new Set([...this.traffic].sort((a,b)=>Math.abs(a.s)-Math.abs(b.s)).slice(0,count));
      this.traffic = this.traffic.filter(car=>closest.has(car));
    }
    for(const car of this.traffic) car.base = this.cruiseSpeed(car.pace);
    const extra = count-this.traffic.length;
    for(let i=0;i<extra;i++) this.addTraffic(85+(i+this.between(.15,.85))*455/extra);
  }

  addTraffic(distance, preferred) {
    const car = {i:this.nextTrafficId++};
    this.placeTraffic(car,distance,preferred);
    this.traffic.push(car);
  }

  get congestion() { return clamp((this.trafficDensity-80)/10,0,1); }

  cruiseSpeed(pace) {
    const fast = pace<FAST_TRAFFIC_SHARE;
    const [low,high] = trafficSpeedRange(fast,this.congestion);
    const percentile = fast ? pace/FAST_TRAFFIC_SHARE : (pace-FAST_TRAFFIC_SHARE)/(1-FAST_TRAFFIC_SHARE);
    return low+(high-low)*percentile;
  }

  // Rank lanes by both headway and the nearest car one lane over. A recycled
  // vehicle can also choose a different longitudinal slot offscreen.
  trafficSlot(car, start, end=start) {
    let best=-Infinity, lane, distance;
    const samples=start===end ? 1 : 8;
    for(let k=0;k<samples;k++) {
      const s=start+(end-start)*(k+this.random())/samples;
      const gaps=[Infinity,Infinity,Infinity,Infinity,Infinity];
      for(const other of this.traffic) {
        if(other===car) continue;
        const gap=Math.abs(other.s-s);
        gaps[other.lane]=Math.min(gaps[other.lane],gap);
        gaps[other.nextLane]=Math.min(gaps[other.nextLane],gap);
      }
      for(let i=0;i<5;i++) {
        const side=Math.min(gaps[i-1]??Infinity,gaps[i+1]??Infinity);
        const score=Math.min(0,gaps[i]-26)+Math.min(0,gaps[i]-14)*4+Math.min(gaps[i],45)*.09
          +Math.min(0,side-10)*1.4+this.random()*4;
        if(score>best) { best=score; lane=i; distance=s; }
      }
    }
    return {lane,distance};
  }

  placeTraffic(car, distance, preferred) {
    const lane=preferred??this.trafficSlot(car,distance).lane;
    const kind = car.i % 9 === 0 ? 2 : car.i % 4 === 0 ? 0 : 1;
    const pace = this.random();
    const base = this.cruiseSpeed(pace);
    Object.assign(car, {generation: (car.generation??0)+1,s: distance, x: laneX(lane), vx: 0, speed: base, acceleration: 0, base, pace, lane,
      nextLane: lane, kind, driftTime:this.between(0,97), check: this.between(3, 11), mergeTime: 0,
      passed: false, hit: false, braking: false, closest: Infinity});
    for(const other of this.traffic) {
      if(other===car || (other.lane!==lane && other.nextLane!==lane)) continue;
      const gap=other.s-distance;
      const margin=Math.sqrt(2*TRAFFIC_BRAKE*Math.max(0,Math.abs(gap)-10));
      if(gap>0) car.speed=Math.min(car.speed,other.speed+margin);
      else if(car.generation>1 || this.trafficTime>0) car.speed=Math.max(car.speed,other.speed-margin);
    }
    car.drift=laneDrift(car);
    car.x+=car.drift;
    car.vx=(laneDrift(car,ONLINE_TICK)-car.drift)/ONLINE_TICK;
  }

  get cashRun() { return Boolean(this.cashRules); }
  get mountain() { return this.runMode==='mountain'; }
  get automatic() { return !this.cashRules?.manual && !this.manualOnly && this.manualShiftTime===0; }
  get heading() { return this.mountain ? this.yaw : Math.atan(this.lateralSlope); }
  get unbanked() {
    if(!this.cashRun || this.end) return 0;
    return this.ramp ? this.rampPayout : runEarnings(this.distance,this.cashRules.payPerMile);
  }

  countCollision() {
    if(!this.cashRun) return;
    this.collisions++;
    if(this.collisions>=COLLISION_LIMIT) this.end='WRECKED';
  }

  shift(direction) {
    if(direction!==1 && direction!==-1) return false;
    if(!this.cashRules?.manual) this.manualShiftTime = MANUAL_OVERRIDE_SECONDS;
    const gear = this.gear+direction;
    if(gear<1 || gear>GEAR_SPEED_LIMITS.length || this.speed>GEAR_SPEED_LIMITS[gear-1]) return false;
    this.gear = gear;
    return true;
  }

  step(dt, input, {distanceLimit=Infinity,simulateTraffic=true}={}) {
    if (this.end) return;
    this.grace = Math.max(0, this.grace - dt);
    this.comboTime = Math.max(0, this.comboTime - dt);
    if (!this.comboTime) this.combo = 0;
    const previousSpeed = this.speed;
    this.manualShiftTime = Math.max(0,this.manualShiftTime-dt);
    const overdrive = this.topSpeed > MAX_SPEED;
    if(this.automatic) this.gear = gearForSpeed(previousSpeed,overdrive);
    const speedRatio = previousSpeed / this.topSpeed;
    // Drive force tapers as speed rises, while aerodynamic drag grows with speed squared.
    const drag = 1.2 + 3.9 * speedRatio ** 2;
    const engine = 10.86 - 4.25 * speedRatio ** 1.4;
    const acceleration = input.throttle ? throttleAcceleration(previousSpeed,this.gear,engine,drag,overdrive) : -drag;
    const gearLimit = overdrive && this.gear===GEAR_SPEED_LIMITS.length ? this.topSpeed : GEAR_SPEED_LIMITS[this.gear-1];
    // If the cap drops mid-run (the reset code), ease down to it instead of snapping.
    const cap = previousSpeed > this.topSpeed ? Math.max(this.topSpeed, previousSpeed - 9 * dt) : this.topSpeed;
    const speedLimit = Math.min(cap,Math.max(previousSpeed,gearLimit));
    this.speed = clamp(this.speed + (acceleration - (input.brake ? 23 : 0)) * dt, 0, speedLimit);
    const roomAhead = Math.max(0,distanceLimit-this.distance);
    this.speed = Math.min(this.speed,Math.sqrt(2*15*roomAhead),roomAhead/dt);
    this.acceleration = (this.speed - previousSpeed) / dt;
    if (this.mountain) {
      this.stepMountain(dt, input);
      return;
    }
    const steeringGrip = Math.min(1, this.speed / 11);
    const steering = input.steer * steeringGrip;
    const direction = Math.sign(steering);
    if (direction !== this.steerDirection) this.steerTime = 0;
    this.steerDirection = direction;
    const coastingVX = this.vx + this.lateralSlope * (this.speed - previousSpeed);
    if (direction) {
      this.steerTime = Math.min(.32, this.steerTime + dt);
      const sweep = clamp((this.steerTime - .1) / .22, 0, 1);
      const lateralLimit = steeringGrip * (23 - 2.6 * (this.speed / STEERING_REFERENCE_SPEED) ** 2);
      // Steering bends the current heading, with stronger input on a sustained press.
      const response = .24 + .76 * Math.min(1,this.speed/FULL_STEERING_SPEED) ** 1.55;
      const lateralAcceleration = steering * (45 + 37 * sweep) * response;
      this.vx = clamp(coastingVX + lateralAcceleration * dt, -lateralLimit, lateralLimit);
      this.lateralSlope = this.vx / this.speed;
    } else {
      // Keep the same heading as speed changes and let collision kicks settle.
      this.vx = ease(coastingVX, this.lateralSlope * this.speed, 28, dt);
    }
    const nextDistance=Math.min(this.ramp?.finish??ROUTE_LENGTH,this.distance+this.speed*dt);
    const slope=this.speed>0 ? this.vx/this.speed : 0;
    const road=advanceOnRoute(this.distance,nextDistance,this.x,slope);
    const lateralSpeed=this.speed*Math.tan(Math.atan(slope)-road.yaw);
    const entrance=this.cashRun && !this.ramp ? rampEntrance(CASH_RAMPS,nextDistance) : null;
    if(entrance && road.x>=RAMP_ENTRY_X) {
      this.ramp=entrance;
      this.rampPayout=runEarnings(nextDistance,this.cashRules.payPerMile);
      this.barrierSide=0;
    }
    const ramp=this.ramp??entrance;
    const center=ramp ? rampCenter(ramp,nextDistance) : 0;
    const min=this.ramp ? Math.max(BARRIER_OFFSET+.12,center-RAMP_HALF_WIDTH+.91) : -BARRIER_OFFSET;
    const max=ramp ? center+RAMP_HALF_WIDTH-.91 : BARRIER_OFFSET;
    this.x=clamp(road.x,min,max);
    if(this.x!==road.x) {
      const side=road.x>max ? 1 : -1;
      const impactSpeed=Math.abs(lateralSpeed);
      if(this.barrierSide!==side && this.speed>(this.cashRun?2:9) && !this.grace) {
        this.events.push({type:'scrape',barrier:true,side,strength:clamp(impactSpeed/18,.15,1)});
        this.speed=Math.max(0,this.speed-Math.min(8,impactSpeed*.55));
        this.countCollision();
        if(this.cashRun) this.grace=.4;
      }
      this.barrierSide=side;
      this.vx=0;
      this.lateralSlope=0;
      if(this.speed>14) this.speed-=6*dt;
    } else {
      if(this.x>min+.2 && this.x<max-.2) this.barrierSide=0;
      this.vx=lateralSpeed;
      this.lateralSlope=Math.tan(this.heading-road.yaw);
    }
    this.distance=nextDistance;
    if(!this.end && simulateTraffic) this.updateTraffic(dt);
    if(!this.end && this.ramp && this.distance>=this.ramp.finish) {
      this.payout=this.rampPayout;
      this.end='CASHED OUT';
    } else if(!this.end && !this.ramp && this.distance>=ROUTE_LENGTH) {
      this.end='ROUTE COMPLETE';
    }
    if (this.end) this.events.push({type:'end', label:this.end});
  }

  stepMountain(dt, input) {
    this.runTime += dt;
    const steer = clamp(input.steer,-1,1);
    const turningIn = Math.abs(steer) > Math.abs(this.wheel) && steer * this.wheel >= 0;
    const turnIn = MOUNTAIN_TURN_IN[0] + (MOUNTAIN_TURN_IN[1] - MOUNTAIN_TURN_IN[0]) * clamp(this.speed / 40, 0, 1);
    this.wheel = ease(this.wheel, steer, turningIn ? turnIn : MOUNTAIN_UNWIND, dt);
    if (!input.steer && Math.abs(this.wheel) < .01) this.wheel = 0;
    const speed = this.speed;
    const maxCurvature = Math.min(MOUNTAIN_LOCK, MOUNTAIN_GRIP / Math.max(1, speed * speed));
    const road = routeCurvature(this.distance);
    // Frenet frame: distance along the road, offset across it, yaw relative to it.
    const along = speed * Math.cos(this.yaw) / Math.max(.35, 1 - road * this.x) * dt;
    const next = clamp(this.distance + along, -200, ROUTE_LENGTH);
    // Steering turns the car; the road turning beneath it changes only the
    // relative yaw, so the car's map heading is exactly preserved.
    this.yaw += speed * this.wheel * maxCurvature * dt + routeHeading(this.distance) - routeHeading(next);
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    this.x += speed * Math.sin(this.yaw) * dt;
    this.distance = next;
    if (Math.abs(this.x) > MOUNTAIN_EDGE) {
      const side = Math.sign(this.x);
      this.x = side * MOUNTAIN_EDGE;
      const into = Math.sin(this.yaw) * side;
      if (into > 0) {
        const impact = speed * into;
        if (this.barrierSide !== side && impact > 1.2) {
          this.events.push({type:'scrape', barrier:true, side, strength:clamp(impact/14,.15,1)});
          this.speed = Math.max(0, this.speed - Math.min(9, impact * .55));
        }
        // The rail turns the car until it runs parallel.
        this.yaw = Math.cos(this.yaw) >= 0 ? 0 : Math.PI;
      }
      this.barrierSide = side;
      if (this.speed > 8) this.speed -= 4 * dt;
    } else if (Math.abs(this.x) < MOUNTAIN_EDGE - .2) {
      this.barrierSide = 0;
    }
    this.vx = this.speed * Math.sin(this.yaw);
    this.lateralSlope = Math.tan(clamp(this.yaw, -1.3, 1.3));
    if (this.distance >= ROUTE_LENGTH) {
      this.end = 'STAGE COMPLETE';
      this.events.push({type:'end', label:this.end});
    }
  }

  canMerge(car, lane) {
    return this.traffic.every(other => {
      if (other === car || (other.lane !== lane && other.nextLane !== lane)) return true;
      const gap = other.s - car.s;
      const futureGap = gap + (other.speed - car.speed) * MERGE_DURATION;
      return Math.abs(gap) > 26 && Math.sign(gap) * futureGap > 26;
    });
  }

  staggerTraffic() {
    const active = new Set(this.traffic);
    const moves = new Map();
    this.staggeredPairs = this.staggeredPairs.filter(([ahead,behind])=>
      active.has(ahead) && active.has(behind) && adjacent(ahead,behind)
      && Math.abs(ahead.s-behind.s)<STAGGER_END);
    for(const [ahead,behind] of this.staggeredPairs) {
      moves.set(ahead,1);
      moves.set(behind,-1);
    }
    const ordered = [...this.traffic].sort((a,b)=>a.s-b.s);
    for(let i=0;i<ordered.length;i++) {
      const car = ordered[i];
      if(moves.has(car)) continue;
      for(let j=i+1;j<ordered.length;j++) {
        const other = ordered[j];
        const gap = other.s-car.s;
        if(gap>=STAGGER_START) break;
        if(moves.has(other) || !adjacent(car,other) || Math.abs(car.speed-other.speed)>STAGGER_SPEED) continue;
        // If the cars are level, give the quicker one room to pull ahead.
        const carLeads = gap<1 && car.base>other.base;
        const ahead = carLeads ? car : other;
        const behind = carLeads ? other : car;
        this.staggeredPairs.push([ahead,behind]);
        moves.set(ahead,1);
        moves.set(behind,-1);
        break;
      }
    }
    return moves;
  }

  updateTraffic(dt, contacts=true) {
    this.trafficTime += dt;
    const ordinaryRange = trafficSpeedRange(false,this.congestion);
    const fastRange = trafficSpeedRange(true,this.congestion);
    for (const car of this.traffic) {
      if (car.s < REAR_TRAFFIC_LIMIT || car.s > 740) {
        const slot=car.s<REAR_TRAFFIC_LIMIT ? this.trafficSlot(car,442,537) : this.trafficSlot(car,-100,-32);
        this.placeTraffic(car,slot.distance,slot.lane);
        this.staggeredPairs=this.staggeredPairs.filter(pair=>!pair.includes(car));
      }
    }
    const moves = this.staggerTraffic();
    for (const car of this.traffic) {
      const [low,high] = car.pace<FAST_TRAFFIC_SHARE ? fastRange : ordinaryRange;
      const phase = this.trafficTime*(.54+car.i%7*.055)+car.i*2.4+car.pace*2*Math.PI;
      const move = moves.get(car);
      const cruising = move===1 ? high : move===-1 ? low-FALL_BACK_SPEED
        : clamp(car.base+(high-low)*.32*Math.sin(phase),low,high);
      let leadGap = Infinity;
      let leadSpeed = Infinity;
      for(const other of this.traffic) {
        const gap = other.s-car.s;
        if(gap>0 && gap<leadGap && Math.abs(other.x-car.x)<2) {
          const closing = Math.max(0,car.speed-other.speed);
          if(gap>=24+closing*closing/(2*TRAFFIC_BRAKE)) continue;
          leadGap = gap;
          leadSpeed = other.speed;
        }
      }
      // Following takes priority over passing. A fixed minimum cruise speed
      // pushed queues through a slower car when a neighbor fell back.
      const headway=8.4+4*(1-this.congestion)+car.pace*1.5;
      const room=leadGap-headway;
      const closing=Math.max(0,car.speed-leadSpeed);
      const follow=leadSpeed+clamp(room*.62,-3,Math.sqrt(2*TRAFFIC_BRAKE*Math.max(0,room)));
      const target=Math.max(0,Math.min(cruising,follow));
      const braking=closing*closing>2*TRAFFIC_BRAKE*Math.max(0,leadGap-8) ? 7.5 : TRAFFIC_BRAKE;
      const speedChange = clamp(ease(car.speed,target,1.5,dt)-car.speed,-braking*dt,TRAFFIC_ACCEL*dt);
      car.speed += speedChange;
      car.acceleration = speedChange/dt;
      car.braking = car.acceleration<(car.braking?-.7:-1.5);
      car.check -= dt;
      if (car.check <= 0 && car.lane === car.nextLane && car.s > 25 && car.s < 270) {
        car.check = this.between(4, 11);
        const lane = car.lane + (this.random() < .5 ? -1 : 1);
        if (lane >= 0 && lane < 5 && this.canMerge(car, lane)) {
          car.nextLane = lane;
          car.mergeTime = 0;
        }
      }
      const oldX = car.x;
      car.driftTime+=dt;
      const drift=laneDrift(car);
      car.x+=drift-car.drift;
      car.drift=drift;
      if (car.lane !== car.nextLane) {
        const wasSignaling = car.mergeTime < SIGNAL_LEAD;
        car.mergeTime += dt;
        if (car.mergeTime >= SIGNAL_LEAD) {
          if (wasSignaling && !this.canMerge(car, car.nextLane)) {
            car.nextLane = car.lane;
          } else {
            const progress = trafficMergeProgress(car.mergeTime);
            car.x = laneX(car.lane) + (car.nextLane - car.lane) * LANE * progress + drift;
            if (car.mergeTime >= SIGNAL_LEAD+MERGE_DURATION) car.lane = car.nextLane;
          }
        }
      }
      car.vx = (car.x - oldX) / dt;
      const previousS = car.s;
      car.s += (car.speed - this.speed) * dt;
      if (!contacts) continue;
      if (Math.abs(car.s) < TRAFFIC_CONTACT_LENGTH || previousS * car.s < 0) {
        const clearance = Math.abs(car.x - this.x) - TRAFFIC_CONTACT_WIDTH;
        if (!this.ramp && !this.end && clearance < 0 && !car.hit) {
          car.hit = this.impact(car.x, Math.hypot(this.speed-car.speed,this.vx-car.vx));
        }
        if (previousS > car.s && Math.abs(car.s) < 3.3 && this.speed - car.speed > MIN_PASS_SPEED) {
          car.closest = Math.min(car.closest, clearance);
        }
      }
      if (previousS >= -4.8 && car.s < -4.8 && !car.passed) {
        car.passed = true;
        if (!car.hit && car.closest >= 0 && car.closest < NEAR_MISS_CLEARANCE) this.nearMiss(car.closest);
      }
    }
  }

  sharedTrafficContact(car, distance, id, alreadyHit) {
    const length=Math.abs(distance-this.distance);
    const width=Math.abs(car.x-this.x);
    if(alreadyHit) return length<=5 && width<=2;
    if(length>=TRAFFIC_CONTACT_LENGTH || width>=TRAFFIC_CONTACT_WIDTH) return false;
    if(!this.impact(car.x,Math.hypot(this.speed-car.speed,this.vx-car.vx))) return false;
    this.events.at(-1).trafficId=id;
    return true;
  }

  nearMiss(clearance) {
    this.combo++;
    this.comboTime = 5.3;
    const multiplier = Math.min(this.combo, 8);
    const tightPass = clearance < TIGHT_PASS_CLEARANCE;
    const points = (tightPass ? 250 : 125) * multiplier;
    this.score += points;
    this.events.push({type:'pass', label:tightPass ? 'THREAD THE NEEDLE' : 'NEAR MISS', points, multiplier});
  }

  impact(otherX, relativeSpeed) {
    if (this.grace > 0 || this.end) return false;
    const side = otherX-this.x;
    this.speed *= .61;
    this.vx += side > 0 ? -6 : 6;
    this.combo = this.comboTime = 0;
    this.grace = 1.35;
    this.countCollision();
    this.events.push({type:'hit',label:'IMPACT',strength:clamp(relativeSpeed/31,.12,1),side:clamp(side/1.6,-1,1)});
    return true;
  }

}
