import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BLOCK, buildBlock, crossing, district} from '../districts.js';
import {ROUTE_LENGTH, ROUTE_SIGNS} from '../route.js';
import {tunnelAt} from '../freeway-tunnels.js';
import {rimCenter, TRAFFIC_MODELS} from '../traffic-visuals.js';
import {readFileSync} from 'node:fs';
import {GLTFLoader} from '../vendor/GLTFLoader.js';
import {Vector3} from '../vendor/three.module.min.js';

test('route blocks are deterministic, varied and keep all solid buildings off the road',()=>{
  const styles=new Set();
  for(let i=0;i<ROUTE_LENGTH/BLOCK;i++){
    const counts={};
    for(const s of [-1,1])styles.add(district(i,s));
    for(const {kind,x,w,depth,s} of buildBlock(i)){
      counts[kind]=(counts[kind]??0)+1;
      assert.ok(s>=0 && s<BLOCK);
      if(depth>1)assert.ok(Math.abs(x)-Math.hypot(w,depth)*.5>12);
      if(kind==='canopy')assert.ok(counts[kind]*2<=92);
      else assert.ok(counts[kind]<=30);
    }
    if(crossing(i)){
      const station=(i+.5)*BLOCK;
      assert.ok(!tunnelAt(station,120));
      assert.ok(!ROUTE_SIGNS.some(sign=>Math.abs(sign.at-station)<112));
    }
  }
  assert.equal(styles.size,6);
  assert.deepEqual(buildBlock(4),buildBlock(4));
  assert.notDeepEqual(buildBlock(4),buildBlock(11));
});
test('cash ramps get a larger passenger-side setback',()=>{
  for(let i=0;i<80;i++){
    const normal=buildBlock(i);
    buildBlock(i,true).forEach(({x},j)=>assert.equal(x,normal[j].x+(x>0?32:0)));
  }
});
test('all detailed vehicles have rotating alloy wheels on both axles and stationary brightwork',async()=>{
  const vec=new Vector3();
  for(const {name} of TRAFFIC_MODELS){
    const file=readFileSync(new URL('../assets/'+name+'.glb',import.meta.url));
    const {scene}=await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'');
    scene.updateMatrixWorld(true);
    const hubs=new Set();
    let fixed=0;
    scene.traverse(obj=>{
      if(!obj.isMesh||obj.material.name!=='Alloy')return;
      const pos=obj.geometry.attributes.position;
      for(let j=0;j<pos.count;j++){
        vec.fromBufferAttribute(pos,j).applyMatrix4(obj.matrixWorld);
        const center=rimCenter(name,vec.x,vec.y,vec.z);
        if(center)hubs.add(Math.sign(vec.x)+'/'+center.join('/'));
        else fixed++;
      }
    });
    assert.equal(hubs.size,4,name);
    assert.ok(fixed>0,name);
  }
});
