import * as T from './vendor/three.module.min.js';
import { PLAYER_CAR_SCALE } from './driving.js';
import { mirrorGlassClip } from './mirror-shape.js';

export const PLAYER_EXTERIOR_LAYER = 1;

export class SceneMirrors {
  constructor(renderer, frames) {
    this.renderer = renderer;
    this.lastFrame = -Infinity;
    this.mainViewport = new T.Vector4();
    this.views = frames.map((frame, i) => ({
      frame, side:i===0?-1:1,
      camera:new T.PerspectiveCamera(41,360/148,.16,115),
      target:new T.WebGLRenderTarget(384,158),
      viewport:new T.Vector4(),
    }));
    for (const {camera} of this.views) camera.layers.enable(PLAYER_EXTERIOR_LAYER);
    this.aim = new T.Vector3();
    this.screen = new T.Scene();
    this.screenCamera = new T.Camera();
    this.surface = new T.ShaderMaterial({
      uniforms:{view:{value:null},right:{value:false}},
      depthTest:false,
      depthWrite:false,
      vertexShader:`
        varying vec2 coords;
        void main(){coords=uv;gl_Position=vec4(position.xy,0.,1.);}
      `,
      fragmentShader:`
        uniform sampler2D view;
        uniform bool right;
        varying vec2 coords;
        bool outside(vec2 p,vec2 a,vec2 b){
          vec2 edge=b-a;
          vec2 offset=p-a;
          return edge.x*offset.y-edge.y*offset.x<0.;
        }
        void main(){
          vec2 p=vec2(right?1.-coords.x:coords.x,1.-coords.y);
          if(${mirrorGlassClip}) discard;
          gl_FragColor=texture2D(view,vec2(1.-coords.x,coords.y));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const quad = new T.Mesh(new T.PlaneGeometry(2,2),this.surface);
    quad.frustumCulled = false;
    this.screen.add(quad);
  }

  setReduced(reduced) {
    for(const {target} of this.views) target.setSize(reduced?160:384,reduced?66:158);
    this.lastFrame=-Infinity;
  }

  draw(scene, exteriorTransform, time, force, hz=30) {
    const renderer = this.renderer;
    if (force || time-this.lastFrame>=1/hz) {
      const bounds = renderer.domElement.getBoundingClientRect();
      let rendered = false;
      for (const {frame,side,camera,target,viewport} of this.views) {
        const box = frame.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        viewport.set(box.left-bounds.left,bounds.bottom-box.bottom,box.width,box.height);
        camera.aspect = viewport.z/viewport.w;
        camera.updateProjectionMatrix();
        camera.position.set(side*.94,1.156,-.86).divideScalar(PLAYER_CAR_SCALE).applyMatrix4(exteriorTransform);
        this.aim.set(side*7.5,.316,17).divideScalar(PLAYER_CAR_SCALE).applyMatrix4(exteriorTransform);
        camera.lookAt(this.aim);
        renderer.setRenderTarget(target);
        renderer.render(scene,camera);
        rendered = true;
      }
      renderer.setRenderTarget(null);
      if (!rendered) return;
      this.lastFrame = time;
    }
    renderer.getViewport(this.mainViewport);
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    for (const {target,viewport,side} of this.views) {
      if (!viewport.z || !viewport.w) continue;
      renderer.setViewport(viewport);
      this.surface.uniforms.view.value = target.texture;
      this.surface.uniforms.right.value = side>0;
      renderer.render(this.screen,this.screenCamera);
    }
    renderer.setViewport(this.mainViewport);
    renderer.autoClear = autoClear;
  }
}
