import test from 'node:test';
import assert from 'node:assert/strict';
import { Drive } from '../driving.js';
import { ROUTE_EXITS, ROUTE_SIGNS, ROUTE_LENGTH, FORK_DISTANCE, MERGE_DISTANCE, METERS_PER_MILE,
  currentHighway, upcomingExits, routeFrame, routeHeading } from '../route.js';

const nextExit=distance=>upcomingExits(distance,1)[0];

test('northbound exit progression starts at Avery and follows the 405 from Exit 94A',()=>{
  assert.equal(nextExit(0).name,'Avery Parkway');
  assert.equal(nextExit(0).number,'85B');
  assert.ok(Math.abs(nextExit(0).distance/METERS_PER_MILE-.12)<1e-9);
  assert.equal(nextExit(nextExit(0).distance).name,'Crown Valley Parkway');
  assert.ok(Math.abs((MERGE_DISTANCE-nextExit(0).distance)/METERS_PER_MILE-8.36)<1e-9);
  assert.equal(nextExit(FORK_DISTANCE-1).number,'94A');
  assert.equal(currentHighway(FORK_DISTANCE),'I-405 CONNECTOR');
  assert.equal(currentHighway(MERGE_DISTANCE),'I-405 NORTH');
  assert.equal(nextExit(MERGE_DISTANCE).name,'Irvine Center Drive');
  assert.ok(ROUTE_EXITS.every((exit,i)=>i===0 || exit.distance>ROUTE_EXITS[i-1].distance));
  assert.equal(ROUTE_EXITS.at(-1).name,'I-5 North');
  assert.equal(nextExit(ROUTE_LENGTH),undefined);
});

test('advance signs correspond to the posted distance and I-5 physically splits from the route',()=>{
  for(const sign of ROUTE_SIGNS.filter(sign=>sign.label==='½ MILE')) {
    assert.ok(Math.abs(sign.distance-sign.at-METERS_PER_MILE/2)<1e-7);
  }
  const frame=routeFrame(MERGE_DISTANCE-100);
  assert.deepEqual(frame.point(0,0),{x:0,z:0,yaw:0});
  const main=frame.point(0,280), branch=frame.branch(MERGE_DISTANCE-FORK_DISTANCE+180);
  assert.ok(branch.x-main.x>70);
  assert.ok(main.z<0 && branch.z<0);
});

test('the run completes at the northern I-405 terminus',()=>{
  const drive=new Drive();
  drive.traffic=[];
  drive.distance=ROUTE_LENGTH-1;
  drive.speed=30;
  drive.step(.05,{throttle:true,brake:false,steer:0});
  assert.equal(drive.distance,ROUTE_LENGTH);
  assert.equal(drive.end,'ROUTE COMPLETE');
});

test('without steering the car keeps a world heading and hits the outside barrier of a bend',()=>{
  for(const [start,side] of [[13500,1],[12820,-1]]) {
    const drive=new Drive();
    drive.traffic=[];
    drive.distance=start;
    drive.speed=44;
    const heading=routeHeading(start);
    const curve=routeFrame(start);
    const input={throttle:true,brake:false,steer:0};
    for(let i=0;i<1200 && !drive.events.length;i++) {
      drive.step(1/120,input);
      if(drive.events.length) break;
      const point=curve.point(drive.x,drive.distance-start);
      assert.ok(Math.abs(point.x)<1e-8);
      assert.ok(Math.abs(routeHeading(drive.distance)+drive.heading-heading)<1e-9);
    }
    assert.equal(drive.events.length,1);
    assert.equal(drive.events[0].type,'scrape');
    assert.equal(drive.events[0].side,side);
    assert.equal(drive.x,side*8.64);
    const contactSpeed=drive.speed;
    drive.step(1/120,{throttle:false,brake:false,steer:0});
    assert.ok(drive.speed<contactSpeed);
    assert.equal(drive.events.length,1);
    assert.equal(drive.end,'');
    for(let i=0;i<36;i++) drive.step(1/120,{throttle:true,brake:false,steer:-side});
    assert.ok(Math.abs(drive.x)<8);
  }
});

test('the upcoming list slides past exits in order and continues across the freeway split',()=>{
  assert.deepEqual(upcomingExits(0).map(exit=>exit.number),['85B','86','88','89']);
  assert.deepEqual(upcomingExits(nextExit(0).distance).map(exit=>exit.number),['86','88','89','90']);
  assert.deepEqual(upcomingExits(FORK_DISTANCE-1).map(exit=>exit.number),['94A','1','2','3']);
  assert.deepEqual(upcomingExits(ROUTE_LENGTH-1).map(exit=>exit.name),['I-5 North']);
  assert.deepEqual(upcomingExits(ROUTE_LENGTH),[]);
});
