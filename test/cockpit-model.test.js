import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { Raycaster, Vector3 } from '../vendor/three.module.min.js';
import { COCKPIT_PULLBACK } from '../cockpit-camera.js';

for (const name of ['cockpit','cockpit-low']) {
  test(name+' keeps speed, gear and navigation visible in the driver view',async()=>{
    const file=readFileSync(new URL('../assets/'+name+'.glb',import.meta.url));
    const {scene}=await new GLTFLoader().parseAsync(
      file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'');
    scene.position.z=-COCKPIT_PULLBACK;
    const wheel=scene.getObjectByName('SteeringWheel');
    const cluster=scene.getObjectByName('DriverDisplay');
    const consoleScreen=scene.getObjectByName('ConsoleDisplay');
    const eye=new Vector3();
    const ray=new Raycaster();
    function visible(screen,x,y) {
      const target=screen.localToWorld(new Vector3(x,y,0));
      ray.far=target.length()-.0001;
      ray.set(eye,target.normalize());
      const [hit]=ray.intersectObject(scene,true);
      assert.ok(!hit,screen.name+' obscured by '+hit?.object.name+' at '+wheel.rotation.z);
    }
    for(const angle of [0,-.42,.42,-.82,.82]) {
      wheel.rotation.z=angle;
      scene.updateMatrixWorld(true);
      for(const x of [-.032,0,.032]) visible(cluster,x,.009);
      visible(cluster,0,-.040);
    }
    for(const x of [-.13,0,.13]) for(const y of [-.14,0,.14]) visible(consoleScreen,x,y);
    for(const pane of ['WindshieldGlass','LeftDoorGlass','RightDoorGlass']) {
      assert.ok(scene.getObjectByName(pane)?.geometry.attributes.uv);
    }
  });
}

test('camera keeps the cluster behind the wheel and left of the road center',async()=>{
  const { driverFraming }=await import('../cockpit-camera.js');
  for(const aspect of [4/3,16/9,21/9]) for(const fov of [60,63,72,88,92]) {
    const {origin,scale}=driverFraming(fov,aspect);
    const wheelX=.5-scale*.172/.881/aspect;
    const gaugeX=.5-scale*.218/1.109/aspect;
    assert.ok(wheelX<.45 && wheelX>.36);
    assert.ok(Math.abs(wheelX-gaugeX)<.002);
    assert.ok(origin+scale*.76<1);
    assert.ok(origin+scale*.22>.41);
    assert.ok(driverFraming(fov,aspect,1).origin<origin-.3);
  }
});

test('speed and acceleration never move the interior or share road depth',async()=>{
  const {World}=await import('../world.js');
  const {PerspectiveCamera,Matrix4}=await import('../vendor/three.module.min.js');
  const {driverFraming,cockpitFov}=await import('../cockpit-camera.js');
  for(const aspect of [4/3,16/9,21/9]) for(const sharp of [true,false]){
    const still=driverFraming(63,aspect);
    for(const speed of [0,.25,.55,.8,1]) for(const motion of [-1,0,1]){
      const fov=cockpitFov(speed,motion);
      const {origin,scale}=driverFraming(fov,aspect);
      assert.equal(scale,still.scale);
      assert.equal(origin,still.origin);
      const camera=new PerspectiveCamera(fov,aspect,.09,850);
      camera.projectionMatrix.elements[9]=2*origin-1;
      const lens=camera.projectionMatrix.clone();
      const calls=[];
      const renderer={autoClear:true,clearDepth(){calls.push('clear');},
        render(scene,cam){
          if(cam.layers.isEnabled(0)){
            assert.ok(!cam.layers.isEnabled(2));
            calls.push('road');
          }else {
            assert.equal(this.autoClear,false);
            assert.equal(cam.projectionMatrix.elements[5],2*still.scale);
            assert.equal(cam.projectionMatrix.elements[0],2*still.scale/aspect);
            calls.push(cam.layers.isEnabled(2)?'cabin':'glass');
          }
        },copyFramebufferToTexture(){calls.push('capture');}};
      World.prototype.renderCabin.call({camera,renderer,exteriorProjection:new Matrix4(),cockpit:{panes:[]}},sharp,scale);
      assert.deepEqual(calls,sharp?['road','clear','cabin']:['road','clear','cabin','capture','glass']);
      assert.ok(camera.projectionMatrix.equals(lens));
      assert.equal(camera.layers.mask,1);
      assert.equal(renderer.autoClear,true);
    }
  }
});
