import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cabinExposure } from '../illumination.js';
import { driverFraming } from '../cockpit-camera.js';

test('cabin light follows the posts, with smooth transitions and no flashing at the wrap',()=>{
  for(const x of [-8.9,0,4,8.8]){
    let last=cabinExposure(0,x).light;
    for(let i=1;i<=960;i++){
      const d=i/10;
      const {light}=cabinExposure(d,x);
      assert.ok(light>=0 && light<=1);
      assert.ok(Math.abs(light-last)<.013);
      assert.ok(Math.abs(light-cabinExposure(d+48,x).light)<1e-12);
      last=light;
    }
  }
  assert.ok(cabinExposure(42,8).light>cabinExposure(42,0).light);
  assert.ok(cabinExposure(42,0).light>cabinExposure(18,0).light+.5);
});
test('tunnels have softer light changes and the mountain has no freeway lighting',()=>{
  for(let d=0;d<48;d++){
    const outside=cabinExposure(d,5).light;
    const inside=cabinExposure(d,5,1).light;
    assert.ok(inside>.4 && inside<.56);
    assert.ok(Math.abs(cabinExposure(d,5,.5).light-(outside+inside)/2)<1e-12);
    assert.equal(cabinExposure(d,5,0,true).light,0);
  }
});
test('the cockpit pulls back about five percent independently of the road',()=>{
  for(const fov of [63,88]){
    const {scale,focal}=driverFraming(fov,16/9);
    assert.ok(scale/.81>.94 && scale/.81<.96);
    assert.equal(focal,.5/Math.tan(fov*Math.PI/360));
  }
});
