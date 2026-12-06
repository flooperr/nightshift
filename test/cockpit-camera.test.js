import test from 'node:test';
import assert from 'node:assert/strict';
import { cockpitAim, followCockpitYaw } from '../cockpit-camera.js';

test('the cockpit aims mostly down the road during steering',()=>{
  const road=.6;
  assert.equal(cockpitAim(road,0),road);
  assert.ok(Math.abs(cockpitAim(road,.25)-road-.09)<1e-9);
  for(const steering of [-1,1]) {
    const angle=cockpitAim(road,steering)-road;
    assert.equal(Math.sign(angle),steering);
    assert.ok(Math.abs(angle)<=.180001);
  }
});

test('camera yaw eases through quick reversals at different frame rates',()=>{
  const left=cockpitAim(0,-.6);
  const right=cockpitAim(0,.6);
  const first=followCockpitYaw(left,right,1/60);
  assert.ok(first>left && first<0);
  const coarse=followCockpitYaw(left,right,.15);
  let fine=left;
  for(let i=0;i<18;i++) fine=followCockpitYaw(fine,right,1/120);
  assert.ok(Math.abs(coarse-fine)<1e-9);
  assert.ok(coarse>0 && coarse<right);
  assert.ok(followCockpitYaw(Math.PI-.04,-Math.PI+.04,1/60)>Math.PI-.04);
});
