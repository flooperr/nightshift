import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Drive, ONLINE_TICK, laneX } from '../driving.js';
import { DriverPrediction, trafficPose } from '../online.js';

const idle={throttle:false,brake:false,steer:0};
const npc=(overrides={})=>({
  i:4,x:0,distance:106,speed:35,vx:0,acceleration:0,kind:0,
  lane:2,nextLane:2,mergeTime:0,...overrides,
});

test('traffic moves forward to the predicted physics time and continues a signaled lane change',()=>{
  const car=npc({nextLane:3,mergeTime:2.5,acceleration:-2});
  const predicted=trafficPose(car,.15);
  assert.ok(predicted.distance>car.distance+5);
  assert.equal(predicted.speed,34.7);
  assert.ok(predicted.vx>0);
  assert.ok(predicted.x>0 && predicted.x<laneX(3));
  const merged=trafficPose(npc({nextLane:3,mergeTime:4.27}),.2);
  assert.equal(merged.x,laneX(3));
  assert.equal(merged.vx,0);
  assert.deepEqual(trafficPose(car,3),trafficPose(car,.35));
});

test('the displayed nearby car and its predicted impact share the same pose under delay',()=>{
  const server=new Drive(()=>.5);
  const view=new Drive(()=>.5);
  const prediction=new DriverPrediction();
  server.distance=100;
  server.speed=60;
  const car=npc();
  prediction.reconcile(server,0,null,false,new Map([['4:1',car]]));
  for(let tick=0;tick<12 && !prediction.feedback.length;tick++) {
    prediction.advance(ONLINE_TICK,idle,()=>true);
  }
  assert.equal(prediction.feedback[0]?.trafficId,'4:1');
  assert.ok(prediction.drive.speed<40);
  prediction.offset.distance=1.5;
  prediction.offset.x=.6;
  prediction.apply(view);
  const [model]=prediction.visibleTraffic(view);
  const hitbox=trafficPose(car,prediction.trafficAge);
  assert.ok(Math.abs(model.s-(hitbox.distance-prediction.drive.distance))<1e-8);
  assert.ok(Math.abs((model.x-view.x)-(hitbox.x-prediction.drive.x))<1e-8);
  assert.ok(model.distance>car.distance+1);
  assert.equal(view.events.length,0);
});

test('acknowledged contact is not replayed as a second impact',()=>{
  const car=npc({distance:103});
  const server=new Drive(()=>.5);
  server.distance=100;
  server.speed=35;
  const prediction=new DriverPrediction();
  prediction.reconcile(server,0,null,true,new Map([['4:1',car]]),['4:1']);
  prediction.advance(ONLINE_TICK,idle,()=>true);
  assert.equal(prediction.feedback.length,0);
  assert.ok(prediction.drive.speed>34);
});

test('the room and the delayed local view follow the same drift through a merge',()=>{
  const game=new Drive(()=>.6);
  game.reset(0);
  game.addTraffic(100,2);
  const car=game.traffic[0];
  car.check=999;
  game.speed=car.speed;
  for(let frame=0;frame<60;frame++) {
    if(frame===5) car.nextLane=3;
    const pose=trafficPose({...car,distance:car.s},.15);
    for(let i=0;i<9;i++) game.updateTraffic(ONLINE_TICK,false);
    assert.ok(Math.abs(pose.x-car.x)<1e-8);
    assert.ok(Math.abs(pose.vx-car.vx)<1e-8);
  }
  assert.equal(car.lane,3);
});
