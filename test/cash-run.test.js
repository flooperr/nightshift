import test from 'node:test';
import assert from 'node:assert/strict';
import { CASH_RAMPS, COLLISION_LIMIT, RAMP_HALF_WIDTH, freewayPoleX, rampCenter, runEarnings } from '../cash-run.js';
import { Drive } from '../driving.js';
import { METERS_PER_MILE } from '../route.js';

const miles=n=>n*METERS_PER_MILE;
const go={throttle:true,brake:false,steer:0};
const eligible=CASH_RAMPS.find(ramp=>ramp.start>miles(2));
test('Cash Run starts paying on the second completed mile',()=>{
  assert.equal(runEarnings(miles(2)-.001),0);
  assert.equal(runEarnings(miles(2)),1000);
  assert.equal(runEarnings(miles(2.9)),1000);
  assert.equal(runEarnings(miles(3)),2000);
});

test('the tenth contact wipes unbanked cash and casual mode never counts contacts',()=>{
  const drive=new Drive(()=>.1);
  drive.reset(0,'cash');
  drive.distance=miles(4);
  for(let i=0;i<COLLISION_LIMIT-1;i++){
    drive.grace=0;
    assert.equal(drive.impact(1,30),true);
  }
  assert.equal(drive.unbanked,3000);
  assert.equal(drive.end,'');
  drive.grace=0;
  drive.impact(1,30);
  assert.equal(drive.end,'WRECKED');
  assert.equal(drive.collisions,10);
  assert.equal(drive.unbanked,0);
  assert.equal(drive.payout,0);
  drive.reset(0,'casual');
  drive.distance=miles(4);
  for(let i=0;i<11;i++){
    drive.grace=0;
    drive.impact(1,30);
  }
  assert.equal(drive.collisions,0);
  assert.equal(drive.end,'');
});

test('steering through the signed opening commits the run, which pays only at the line',()=>{
  const drive=new Drive(()=>.1);
  drive.reset(0,'cash');
  drive.traffic=[];
  drive.distance=eligible.start+12;
  drive.x=9.8;
  drive.speed=32;
  for(let i=0;i<80&&!drive.ramp;i++) drive.step(1/120,{...go,steer:1});
  assert.equal(drive.ramp,eligible);
  const expected=runEarnings(drive.distance);
  assert.equal(drive.payout,0);
  // Stay inside the actual side road while advancing to the payout line.
  for(let t=0;t<15&&!drive.end;t+=1/120) {
    const ahead=drive.distance+Math.max(8,drive.speed*.32);
    const target=Math.atan2(rampCenter(eligible,ahead)-drive.x,ahead-drive.distance);
    const steer=Math.max(-1,Math.min(1,(target-drive.heading)*4));
    drive.step(1/120,{...go,steer});
  }
  assert.equal(drive.end,'CASHED OUT');
  assert.equal(drive.distance,eligible.finish);
  assert.equal(drive.payout,expected);
  assert.equal(drive.unbanked,0);
  drive.step(1,go);
  assert.equal(drive.payout,expected);
});

test('passing a ramp on the freeway does not award a payout',()=>{
  const drive=new Drive(()=>.1);
  drive.reset(0,'cash');
  drive.traffic=[];
  drive.distance=eligible.start-5;
  drive.speed=40;
  for(let i=0;i<1100;i++) drive.step(1/120,go);
  assert.ok(drive.distance>eligible.entryEnd);
  assert.equal(drive.ramp,null);
  assert.equal(drive.payout,0);
});

test('crashing on the exit ramp still loses its pending payout',()=>{
  const drive=new Drive(()=>.1);
  drive.reset(0,'cash');
  drive.ramp=eligible;
  drive.rampPayout=1000;
  drive.collisions=9;
  drive.distance=eligible.finish-5;
  drive.speed=42;
  drive.x=rampCenter(eligible,drive.distance)+4;
  drive.step(1/120,{...go,steer:1});
  assert.equal(drive.end,'WRECKED');
  assert.equal(drive.payout,0);
});

test('Cash Run locks traffic at 75 and Hard locks traffic at 95 with permanent manual gears',()=>{
  const drive=new Drive(()=>.1);
  drive.reset(0,'cash');
  assert.equal(drive.trafficDensity,75);
  const regularCars=drive.traffic.length;
  drive.setTrafficDensity(100);
  assert.equal(drive.trafficDensity,75);
  assert.equal(drive.automatic,true);

  drive.reset(0,'cash-hard');
  assert.ok(drive.traffic.length>regularCars);
  assert.equal(drive.trafficDensity,95);
  drive.setTrafficDensity(10);
  assert.equal(drive.trafficDensity,95);
  assert.equal(drive.automatic,false);
  drive.traffic=[];
  for(let i=0;i<960;i++) drive.step(1/120,go);
  assert.equal(drive.gear,1);
  assert.equal(drive.automatic,false);
  assert.equal(drive.shift(1),true);
  for(let i=0;i<960;i++) drive.step(1/120,go);
  assert.equal(drive.gear,2);
  assert.equal(drive.automatic,false);
});

test('Hard Cash Run pays $2,000 per completed mile from mile 2 through the payout line',()=>{
  const drive=new Drive(()=>.1);
  drive.reset(75,'cash-hard');
  drive.traffic=[];
  drive.distance=miles(2)-.001;
  assert.equal(drive.unbanked,0);
  drive.distance=miles(2);
  assert.equal(drive.unbanked,2000);
  drive.distance=miles(3);
  assert.equal(drive.unbanked,4000);
  drive.distance=eligible.start+15;
  drive.x=10.4;
  drive.speed=25;
  drive.vx=10;
  drive.lateralSlope=.4;
  drive.step(.03,{...go,steer:1});
  assert.equal(drive.ramp,eligible);
  assert.equal(drive.rampPayout,2000);
  drive.distance=eligible.finish-.1;
  drive.x=rampCenter(eligible,drive.distance);
  drive.step(.03,go);
  assert.equal(drive.end,'CASHED OUT');
  assert.equal(drive.payout,2000);
});

test('streetlight poles stay clear of the ramp while regular poles remain beside the highway',()=>{
  assert.equal(freewayPoleX(-1,[eligible],eligible.start),-11.6);
  assert.equal(freewayPoleX(1,[eligible],eligible.start-1),11.6);
  assert.ok(freewayPoleX(1,[eligible],eligible.start)>rampCenter(eligible,eligible.start)+RAMP_HALF_WIDTH);
  assert.equal(freewayPoleX(1,[eligible],eligible.finish),11.6);
});
