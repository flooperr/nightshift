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
  assert.equal(displayed.size,8);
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

test('both fleet resolutions contain painted bodies and working light materials',()=>{
  for(const {name} of TRAFFIC_MODELS) for(const suffix of ['','-low']) {
    const glb=readFileSync(new URL('../assets/'+name+suffix+'.glb',import.meta.url));
    const json=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
    const materials=new Set(json.materials.map(m=>m.name));
    for(const mat of ['Paint','Alloy','Glass','Head','Tail','Plate','Rubber']) {
      assert.ok(materials.has(mat),name+suffix+' missing '+mat);
    }
    assert.ok(json.meshes.length<=12);
  }
});

test('traffic views progress from rear through side to front',async()=>{
  const {trafficView,TRAFFIC_ANGLES}=await import('../traffic-visuals.js');
  TRAFFIC_ANGLES.forEach((degrees,index)=>assert.equal(trafficView(degrees),index));
  assert.equal(trafficView(4),0);
  assert.equal(trafficView(175),11);
});

test('the occasional sports car is stable for a vehicle lifetime and never replaces friends',()=>{
  const sports=TRAFFIC_MODELS.findIndex(model=>model.name==='stingray');
  assert.ok(sports>=0);
  for(let generation=1;generation<=43;generation++){
    let count=0;
    for(let i=0;i<43;i++){
      const car={i,generation,kind:i%3};
      if(trafficModel(car)===sports)count++;
      assert.equal(trafficModel(car),trafficModel({...car,x:2,s:120,vx:-2,braking:true}));
      assert.equal(trafficModel({...car,isFriend:true}),0);
    }
    assert.equal(count,1);
  }
  assert.notEqual(trafficModel({i:12,kind:1,generation:1}),trafficModel({i:12,kind:1,generation:2}));
});
