import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { TRAFFIC_MODELS,trafficModel } from '../traffic-visuals.js';
import { cockpitFov } from '../cockpit-camera.js';

test('the full traffic fleet maps deterministically from the existing network IDs',()=>{
  const displayed=new Set();
  for(let i=0;i<256;i++) {
    const car={i,kind:i%9===0?2:i%4===0?0:1};
    displayed.add(trafficModel(car));
  }
  assert.equal(displayed.size,7);
  assert.equal(trafficModel({i:7,kind:2,isFriend:true}),0);
  for(const model of TRAFFIC_MODELS) {
    const glb=readFileSync(new URL('../assets/'+model.name+'.glb',import.meta.url));
    assert.equal(glb.toString('ascii',0,4),'glTF');
    assert.equal(glb.readUInt32LE(8),glb.length);
  }
});

test('speed widens the view substantially and the reduced camera preset dampens the widening',()=>{
  assert.equal(cockpitFov(0,0),63);
  assert.equal(cockpitFov(1,0),88);
  assert.ok(cockpitFov(.9,1)>cockpitFov(.9,-1));
  assert.ok(cockpitFov(1,0,.22)<70);
});
