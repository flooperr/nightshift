import test from 'node:test';
import assert from 'node:assert/strict';
import { Drive, laneX, laneDrift, trafficBlinker, MAX_SPEED, UNLOCKED_SPEED } from '../driving.js';
import { routeFrame, routeHeading } from '../route.js';
import { engineRpm, GEAR_SPEED_LIMITS, REDLINE_RPM } from '../transmission.js';
import { mphToMetersPerSecond, speedInMph } from '../units.js';

// A nearly straight stretch of the mapped I-405 for powertrain and handling tests.
const STRAIGHT_SECTION=120920;
const straight={throttle:false,brake:false,steer:0};
function advance(game, seconds, input=straight) {
  for(let i=0;i<Math.round(seconds*120);i++) game.step(1/120,input);
}
function scenario() {
  const game=new Drive(()=>.36);
  game.distance=STRAIGHT_SECTION;
  game.speed=29;
  game.gear=4;
  game.traffic.forEach((car,index)=>game.placeTraffic(car,600+index*1.2,index%5));
  return game;
}

test('the car accelerates, steers smoothly, and brakes to a stop',()=>{
  const game=scenario();
  advance(game,2,{...straight,throttle:true});
  assert.ok(game.speed>GEAR_SPEED_LIMITS[3]);
  advance(game,.08,{...straight,steer:1});
  assert.ok(game.x>0&&game.x<1);
  advance(game,2,{...straight,steer:1});
  assert.equal(game.x,8.64);
  const barrierContacts=game.events.filter(event=>event.type==='scrape');
  assert.equal(barrierContacts.length,1);
  assert.equal(barrierContacts[0].side,1);
  advance(game,5,{...straight,brake:true});
  assert.equal(game.speed,0);
  assert.ok(game.distance>STRAIGHT_SECTION+100);
});

test('holding steer sweeps across all lanes',()=>{
  const game=scenario();
  game.traffic=[];
  game.speed=50;
  game.x=laneX(0);
  advance(game,.9,{...straight,steer:1});
  assert.ok(game.x>=laneX(4));
});

test('releasing steer holds the current heading as speed changes',()=>{
  const game=scenario();
  game.traffic=[];
  game.speed=50;
  game.gear=6;
  advance(game,.08,{...straight,steer:-1});
  const {x, distance} = game;
  const slope = game.vx / game.speed;
  advance(game,.3,{...straight,throttle:true});
  assert.ok(game.x < x - 1);
  const point=routeFrame(distance).point(game.x,game.distance-distance);
  assert.ok(Math.abs(point.x-x+slope*point.z)<1e-8);

  advance(game,.12,{...straight,steer:1});
  assert.ok(game.vx > 0);
});

test('a quick countersteer tap reduces the angle before a held press reverses it',()=>{
  for(const sign of [-1,1]) {
    const game=scenario();
    game.traffic=[];
    game.speed=50;
    advance(game,.24,{...straight,steer:sign});
    advance(game,.04);
    const {x, lateralSlope} = game;

    advance(game,.07,{...straight,steer:-sign});
    assert.ok(sign * (game.x - x) > 0);
    assert.ok(sign * game.lateralSlope > 0);
    assert.ok(Math.abs(game.lateralSlope) < Math.abs(lateralSlope));

    const adjustedHeading=routeHeading(game.distance)+game.heading;
    advance(game,.04);
    assert.ok(Math.abs(routeHeading(game.distance)+game.heading-adjustedHeading)<1e-9);
    advance(game,.35,{...straight,steer:-sign});
    assert.ok(sign * game.vx < 0);
  }
});

// Isolate the lane change from the driver's ordinary steering corrections.
function mergeX(car) { return car.x-laneDrift(car); }
function mergeVX(car) { return car.vx-(laneDrift(car)-laneDrift(car,-1/120))*120; }

test('traffic blinks before and throughout a gradual merge, then recycles normally',()=>{
  const game=scenario();
  const car=game.traffic[0];
  game.placeTraffic(car,90,2);
  car.check=0;
  advance(game,.15);
  assert.equal(car.nextLane,1);
  assert.equal(trafficBlinker(car),-1);
  assert.ok(Math.abs(mergeX(car)-laneX(2))<1e-9);
  advance(game,.3);
  assert.equal(trafficBlinker(car),0);
  assert.ok(Math.abs(mergeX(car)-laneX(2))<1e-9);
  advance(game,.75);
  assert.ok(mergeX(car)<laneX(2));
  assert.ok(Math.abs(mergeVX(car))<.1);
  advance(game,.25);
  assert.equal(trafficBlinker(car),-1);
  advance(game,1.25);
  assert.ok(Math.abs(mergeVX(car))>1.9 && Math.abs(mergeVX(car))<2.2);
  advance(game,1.58);
  assert.ok(Math.abs(mergeVX(car))<.1);
  advance(game,.1);
  assert.ok(Math.abs(mergeX(car)-laneX(1))<1e-9);
  assert.equal(car.lane,1);
  assert.equal(trafficBlinker(car),0);
  car.s=-49;
  advance(game,.02);
  assert.ok(car.s<0);
  car.s=-110;
  advance(game,.02);
  assert.ok(car.s>400&&car.s<550);
});

test('traffic cancels a signaled merge if the destination lane closes during the warning',()=>{
  const game=scenario();
  const [car, other]=game.traffic;
  game.placeTraffic(car,90,2);
  car.check=0;
  advance(game,.15);
  assert.equal(car.nextLane,1);
  game.placeTraffic(other,car.s+10,1);
  advance(game,1.1);
  assert.equal(car.nextLane,2);
  assert.ok(Math.abs(mergeX(car)-laneX(2))<1e-9);
  assert.equal(trafficBlinker(car),0);
});

test('a close pass scores once and increases the next pass multiplier',()=>{
  const game=scenario();
  game.speed=65;
  for(let i=0;i<2;i++){
    const car=game.traffic[i];
    game.placeTraffic(car,2,3);
    car.x=2.2;
    car.nextLane=car.lane;
    advance(game,.32);
  }
  assert.equal(game.score,750);
  assert.equal(game.combo,2);
  assert.equal(game.events.some(event=>event.type==='hit'),false);
  assert.deepEqual(game.events.filter(e=>e.type==='pass').map(e=>e.points),[250,500]);
});

test('the smaller player car fits a narrow gap and still hits cars in a tighter gap',()=>{
  for(const [offset, fits] of [[1.76,true],[1.65,false]]) {
    const game=scenario();
    game.speed=65;
    for(const [i, side] of [[0,-1],[1,1]]) {
      const car=game.traffic[i];
      game.placeTraffic(car,2,2+side);
      car.x=side*offset;
    }
    advance(game,.32);
    assert.equal(game.events.some(event=>event.type==='hit'),!fits);
    assert.equal(game.events.some(event=>event.type==='pass'),fits);
  }
});

test('collisions slow the car, reset combos, and leave the drive playable',()=>{
  const game=scenario();
  game.combo=3;
  game.comboTime=3;
  game.speed=MAX_SPEED;
  game.gear=8;
  game.placeTraffic(game.traffic[0],3,2);
  advance(game,1);
  assert.equal(game.end,'');
  assert.equal(game.combo,0);
  assert.equal(game.score,0);
  assert.ok(game.speed<MAX_SPEED*.7);
  const hits=game.events.filter(event=>event.type==='hit');
  assert.equal(hits.length,1);
  assert.ok(hits[0].strength>.6);
  const distance=game.distance;
  advance(game,1,{...straight,throttle:true});
  assert.ok(game.distance>distance);
  assert.equal(game.end,'');
});

test('the launch takes about three seconds, acceleration tapers, and speed caps at 150 mph',()=>{
  const game=new Drive(()=>.36);
  game.traffic=[];
  game.distance=STRAIGHT_SECTION;
  assert.equal(game.speed,0);
  const throttle={...straight,throttle:true};
  let frames=0;
  const reach=mph=>{
    const target=mphToMetersPerSecond(mph);
    while(game.speed<target && frames<120*20) {
      if(game.speed>=GEAR_SPEED_LIMITS[game.gear-1]) game.shift(1);
      game.step(1/120,throttle);
      frames++;
    }
    assert.ok(game.speed>=target);
    return frames/120;
  };
  const fifty=reach(50), sixty=reach(60), hundred=reach(100), top=reach(150);
  assert.equal(game.gear,8);
  assert.ok(Math.abs(sixty-3)<.03);
  assert.ok(top-hundred>2*(hundred-fifty));
  advance(game,5,throttle);
  assert.equal(game.speed,MAX_SPEED);
  assert.equal(speedInMph(game.speed),150);
});


test('the unlocked speed cap lets the automatic use ninth gear up to 210 mph',()=>{
  const game=new Drive(()=>.36);
  game.traffic=[];
  game.distance=STRAIGHT_SECTION;
  game.topSpeed=UNLOCKED_SPEED;
  const throttle={...straight,throttle:true};
  for(let frame=0;frame<120*90 && game.speed<UNLOCKED_SPEED;frame++) game.step(1/120,throttle);
  assert.equal(game.gear,9);
  assert.equal(speedInMph(game.speed),210);
  assert.equal(engineRpm(game.speed,game.gear,true,game.topSpeed),REDLINE_RPM);
  assert.ok(engineRpm(mphToMetersPerSecond(180),9,true,game.topSpeed)<REDLINE_RPM);
});
test('manual gears have individual limits and downshifts cannot over-rev the engine',()=>{
  const game=new Drive();
  const throttle={...straight,throttle:true};
  game.traffic=[];
  game.distance=STRAIGHT_SECTION;
  assert.equal(game.gear,1);
  assert.equal(game.shift(-1),false);
  for(let gear=1;gear<=9;gear++) {
    const limit=Math.min(MAX_SPEED,GEAR_SPEED_LIMITS[gear-1]);
    game.speed=limit-mphToMetersPerSecond(.04);
    advance(game,1,throttle);
    assert.equal(game.gear,gear);
    assert.equal(game.speed,limit);
    const rpm=engineRpm(game.speed,gear,true);
    assert.ok(rpm<=REDLINE_RPM);
    if(gear<=8) assert.equal(rpm,REDLINE_RPM);
    if(gear>1 && gear<=8) assert.equal(game.shift(-1),false);
    if(gear===9) {
      assert.equal(game.shift(1),false);
      break;
    }
    const speed=game.speed;
    assert.equal(game.shift(1),true);
    assert.equal(game.speed,speed);
    assert.ok(engineRpm(game.speed,game.gear,true)<rpm);
  }
  assert.equal(game.shift(-1),true);
  assert.equal(game.gear,8);
  game.reset();
  assert.equal(game.gear,1);
});

test('one gear too high weakens acceleration without bleeding speed',()=>{
  const throttle={...straight,throttle:true};
  for(let gear=1;gear<8;gear++) {
    const sequential=new Drive();
    const skipped=new Drive();
    for(const game of [sequential,skipped]){
      game.traffic=[];
      game.gear=gear;
      game.speed=GEAR_SPEED_LIMITS[gear-1];
      assert.equal(game.shift(1),true);
    }
    assert.equal(skipped.shift(1),true);
    advance(sequential,.5,throttle);
    advance(skipped,.5,throttle);
    assert.ok(sequential.speed>GEAR_SPEED_LIMITS[gear-1]);
    assert.ok(skipped.speed>GEAR_SPEED_LIMITS[gear-1]);
    assert.ok(skipped.speed<sequential.speed);
  }
});

test('two gears high accelerates less than one high, three holds, and four or more loses speed',()=>{
  const start=mphToMetersPerSecond(73);
  const speeds=[5,6,7,8,9].map(gear=>{
    const game=new Drive();
    game.traffic=[];
    game.speed=start;
    game.gear=gear;
    game.manualShiftTime=5;
    advance(game,.75,{...straight,throttle:true});
    return game.speed;
  });
  assert.ok(speeds[0]>speeds[1] && speeds[1]>start);
  assert.equal(speeds[2],start);
  assert.ok(speeds[3]<start && speeds[4]<start);
});

test('automatic selects gears on acceleration and braking',()=>{
  const game=new Drive();
  game.traffic=[];
  game.distance=STRAIGHT_SECTION;
  assert.equal(game.automatic,true);
  advance(game,20,{...straight,throttle:true});
  assert.equal(game.gear,8);
  assert.equal(game.speed,MAX_SPEED);
  advance(game,4,{...straight,brake:true});
  assert.equal(game.gear,1);
  assert.equal(game.speed,0);
  game.reset();
  assert.equal(game.automatic,true);
});

test('each gear input extends manual control by five driving seconds',()=>{
  const game=new Drive();
  game.traffic=[];
  assert.equal(game.shift(1),true);
  assert.equal(game.gear,2);
  advance(game,4);
  assert.equal(game.automatic,false);
  assert.equal(game.shift(1),true);
  advance(game,4.9);
  assert.equal(game.automatic,false);
  assert.equal(game.gear,3);
  advance(game,.11);
  assert.equal(game.automatic,true);
  assert.equal(game.gear,1);
});

test('opening traffic includes 35 cars with ordinary and occasional faster cruise speeds',()=>{
  let seed=13;
  const game=new Drive(()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32));
  let fast=0;
  for(let run=0;run<8;run++) {
    assert.equal(game.traffic.length,35);
    assert.ok(game.traffic.at(-1).s<540);
    for(const car of game.traffic) {
      const mph=speedInMph(car.speed);
      if(mph>=100) {
        fast++;
        assert.ok(mph<=130);
      } else {
        assert.ok(mph>=70 && mph<=92);
      }
    }
    game.reset();
  }
  assert.ok(fast>5 && fast<30);
});

test('dense settings fill the highway with traffic cruising around 50 mph',()=>{
  const game=new Drive(()=>.36);
  for(const [density,count] of [[0,0],[50,35],[90,91],[100,120]]) {
    game.reset(density);
    assert.equal(game.traffic.length,count);
    if(density>=90) {
      assert.ok(game.traffic.every(car=>speedInMph(car.speed)>=40 && speedInMph(car.speed)<=62));
    }
  }
});

test('changing traffic density mid-run preserves nearby cars and eases to the new speed',()=>{
  const game=new Drive(()=>.36);
  const nearest=game.traffic[0];
  const before=nearest.speed;
  game.setTrafficDensity(100);
  assert.equal(game.traffic.length,120);
  assert.equal(game.traffic[0],nearest);
  assert.equal(nearest.speed,before);
  assert.ok(game.traffic.slice(35).every(car=>car.s>=85));
  advance(game,3);
  assert.ok(speedInMph(nearest.speed)>=40 && speedInMph(nearest.speed)<=62);
  game.setTrafficDensity(10);
  assert.equal(game.traffic.length,7);
  assert.ok(game.traffic.includes(nearest));
  game.setTrafficDensity(0);
  assert.deepEqual(game.traffic,[]);
});

test('adjacent traffic opens and closes gaps at light, medium, and heavy densities',()=>{
  for(const density of [1,50,85,90,100]){
    const game=new Drive(()=>.36);
    game.reset(density);
    game.traffic=[];
    game.addTraffic(180,1);
    game.addTraffic(182,2);
    const [left,right]=game.traffic;
    left.check=right.check=999;
    game.speed=left.speed;
    let opening=false,closing=false;
    for(let i=0;i<16*120;i++){
      game.updateTraffic(1/120);
      opening ||= right.speed-left.speed>.3;
      closing ||= left.speed-right.speed>.3;
    }
    assert.ok(opening && closing,`traffic gaps at ${density}%`);
  }
});

test('side-by-side traffic pulls apart promptly and lights the brakes on the trailing car',()=>{
  for(const density of [20,50,85,90,100]) {
    const game=new Drive(()=>.36);
    game.reset(density);
    game.traffic=[];
    game.addTraffic(180,1);
    game.addTraffic(180,2);
    const [a,b]=game.traffic;
    a.check=b.check=999;
    game.speed=a.speed;
    const initialSpeed=a.speed;
    for(let i=0;i<60;i++) game.updateTraffic(1/120);
    assert.equal(a.braking,true);
    assert.ok(a.speed<initialSpeed && b.speed>initialSpeed);
    for(let i=0;i<300;i++) game.updateTraffic(1/120);
    assert.ok(b.s-a.s>=14,`traffic gap at ${density}%`);
  }
});

test('steering taps build up gradually through 80 mph',()=>{
  const speeds=[15,40,60,75,80,100].map(mph=>{
    const game=new Drive();
    game.traffic=[];
    game.speed=mphToMetersPerSecond(mph);
    advance(game,.08,{...straight,steer:1});
    return game.vx;
  });
  assert.ok(speeds[0]>0);
  assert.ok(speeds[1]<speeds[5]*.55);
  assert.ok(speeds[2]<speeds[5]*.8);
  assert.ok(speeds[3]<speeds[4]);
  assert.ok(Math.abs(speeds[4]-speeds[5])<.04);
});

test('resetting the speed cap mid-run eases the car back down to 150 mph',()=>{
  const game=new Drive(()=>.36);
  game.traffic=[];
  game.distance=STRAIGHT_SECTION;
  game.speed=UNLOCKED_SPEED;
  const throttle={...straight,throttle:true};
  game.step(1/120,throttle);
  assert.ok(game.speed>MAX_SPEED);
  for(let frame=0;frame<120*15;frame++) game.step(1/120,throttle);
  assert.equal(game.speed,MAX_SPEED);
  assert.equal(game.gear,8);
});

test('opening traffic has uneven spacing and avoids adjacent rows even on crowded runs',()=>{
  let seed=914;
  const game=new Drive(()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32));
  for(const density of [50,75,95,100]) {
    let level=0,total=0;
    for(let run=0;run<12;run++) {
      game.reset(density);
      const gaps=new Set();
      for(const [i,car] of game.traffic.entries()) {
        if(i>0) gaps.add((car.s-game.traffic[i-1].s).toFixed(1));
        const adjacent=game.traffic.some(other=>Math.abs(other.lane-car.lane)===1 && Math.abs(other.s-car.s)<4.8);
        if(adjacent) level++;
        total++;
        assert.ok(game.traffic.every(other=>other===car || other.lane!==car.lane || Math.abs(other.s-car.s)>10));
      }
      assert.ok(gaps.size>15);
    }
    assert.ok(level/total<.16,'staggered at '+density+'%');
  }
});

test('drivers correct in both directions at different times without touching lane lines or signaling',()=>{
  const game=new Drive(()=>.4);
  game.reset(0);
  for(let i=0;i<5;i++) game.addTraffic(100+i*45,i);
  game.speed=game.traffic[0].speed;
  const paths=game.traffic.map(car=>{ car.check=999; return []; });
  let opposed=false;
  for(let frame=0;frame<60*18;frame++) {
    const before=game.traffic.map(car=>car.vx);
    game.updateTraffic(1/60,false);
    for(const [i,car] of game.traffic.entries()) {
      const offset=car.x-laneX(car.lane);
      paths[i].push(offset);
      assert.ok(Math.abs(offset)<.42);
      assert.ok(Math.abs(car.vx)<.5 && Math.abs(car.vx-before[i])<.017);
      assert.equal(trafficBlinker(car),0);
      assert.equal(car.generation,1);
    }
    opposed ||= game.traffic[0].vx*game.traffic[1].vx<-.005;
  }
  assert.ok(opposed);
  for(const path of paths) assert.ok(Math.max(...path)-Math.min(...path)>.12);
});

test('a trailing driver can ease below cruise speed when the lead car gives way',()=>{
  const game=new Drive(()=>.4);
  game.reset(0);
  game.addTraffic(40,1);
  game.addTraffic(54,1);
  const [car,lead]=game.traffic;
  car.speed=game.speed=32;
  lead.speed=28;
  lead.base=28;
  let slowest=car.speed;
  for(let i=0;i<180;i++){
    game.updateTraffic(1/60,false);
    assert.ok(lead.s-car.s>6);
    slowest=Math.min(slowest,car.speed);
  }
  assert.ok(slowest<mphToMetersPerSecond(70));
});
