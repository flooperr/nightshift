import * as T from './vendor/three.module.min.js';
import { BARRIER_FACE } from './driving.js';
import { FORK_DISTANCE, MERGE_DISTANCE, ROUTE_EXITS, ROUTE_LENGTH, ROUTE_SIGNS } from './route.js';
import { CASH_RAMPS } from './cash-run.js';

// Cut-and-cover tunnels on quiet stretches of the freeway: never near an exit,
// an overhead sign, a cash ramp or the I-5/I-405 split.
const WALL = BARRIER_FACE + .45, SHOULDER = 5.2, CEILING = 7, CROWN = 8.6;
// Cross-section, left wall to right wall.
const PROFILE = [[-WALL,0],[-WALL,SHOULDER],[-CROWN,CEILING],[CROWN,CEILING],[WALL,SHOULDER],[WALL,0]];
const VIEW_BEHIND = 120, VIEW_AHEAD = 780, ROWS = 120;
export const TUNNEL_LIGHT_SPACING = 12;

function buildTunnels() {
  const blocked = [
    ...ROUTE_SIGNS.map(sign => [sign.at - 320, sign.at + 160]),
    ...ROUTE_EXITS.map(exit => [exit.distance - 420, exit.distance + 320]),
    ...CASH_RAMPS.map(ramp => [ramp.start - 180, ramp.finish + 180]),
    [FORK_DISTANCE - 1000, FORK_DISTANCE + 1600],
    [MERGE_DISTANCE - 500, MERGE_DISTANCE + 500],
  ];
  const clear = (a, b) => blocked.every(([s, e]) => b < s || a > e);
  const tunnels = [];
  for (let at = 1900; at < ROUTE_LENGTH - 1500;) {
    // Lengths vary between about a quarter and a third of a mile.
    const length = 380 + Math.round((Math.sin(at * .0137) * .5 + .5) * 220);
    if (clear(at, at + length)) {
      tunnels.push({start: at, end: at + length});
      at += length + 3200;
    } else at += 60;
  }
  return tunnels;
}

export const FREEWAY_TUNNELS = buildTunnels();

// The tunnel covering a route distance, optionally widened by a margin.
export function tunnelAt(distance, margin = 0) {
  return FREEWAY_TUNNELS.find(t => distance >= t.start - margin && distance <= t.end + margin);
}

// The next tunnel that is still in view, for the road shader.
export function tunnelNear(distance) {
  return FREEWAY_TUNNELS.find(t => t.end > distance - VIEW_BEHIND && t.start < distance + VIEW_AHEAD);
}

const fogChunk = `
  uniform vec3 fogTint; uniform float fogDensity;
  vec3 fogged(vec3 c,float depth){return mix(c,fogTint,1.-exp(-fogDensity*fogDensity*depth*depth));}
`;

function tunnelMaterial() {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {fogTint: {value: new T.Color(0x383b53)}, fogDensity: {value: .00335}},
    vertexShader: `
      attribute vec2 cross; attribute float meters;
      varying vec2 vCross; varying float vMeters; varying float depth;
      void main(){
        vCross=cross; vMeters=meters;
        vec4 view=modelViewMatrix*vec4(position,1.);
        depth=-view.z;
        gl_Position=projectionMatrix*view;
      }
    `,
    fragmentShader: `
      varying vec2 vCross; varying float vMeters; varying float depth;
      ${fogChunk}
      float band(float v,float at,float w){return exp(-pow((v-at)/w,2.));}
      void main(){
        float x=vCross.x, y=vCross.y, side=sign(x);
        float spacing=${TUNNEL_LIGHT_SPACING.toFixed(1)};
        float cell=mod(vMeters,spacing)-spacing*.5;
        float pool=exp(-cell*cell/18.);
        vec3 c;
        if(y>${(CEILING - .01).toFixed(2)}){
          // Ceiling: dark panels with two rows of light fixtures.
          c=vec3(.045,.05,.065);
          float fixture=(1.-smoothstep(1.4,1.6,abs(cell)))*(1.-smoothstep(.22,.3,abs(abs(x)-4.2)));
          c+=vec3(1.3,1.42,1.55)*fixture;
          c+=vec3(.05,.06,.075)*pool;
        } else {
          // Walls: tiled concrete washed by the lights overhead.
          float seam=max(1.-smoothstep(.02,.05,abs(mod(vMeters,4.)-2.)-1.95),
            1.-smoothstep(.015,.04,abs(mod(y,1.2)-.6)-.57));
          c=mix(vec3(.13,.138,.158),vec3(.085,.09,.105),seam*.7);
          c*=.75+.8*pool*smoothstep(.5,5.,y);
          // Neon runs: deep blue on the left, red on the right, cyan and pink up top.
          vec3 low=side<0. ? vec3(.12,.32,1.25) : vec3(1.3,.12,.24);
          vec3 high=side<0. ? vec3(.2,.95,1.2) : vec3(1.15,.25,.85);
          float flow=.82+.18*sin(vMeters*.35);
          c+=low*(band(y,1.05,.045)*1.4+band(y,1.05,.35)*.12)*flow;
          c+=high*(band(y,4.85,.04)*1.2+band(y,4.85,.3)*.1);
        }
        gl_FragColor=vec4(fogged(c,depth),1.);
      }
    `,
  });
}

function portalMaterial() {
  return new T.MeshBasicMaterial({color: 0x161c28, side: T.DoubleSide});
}

// The concrete face around a tunnel mouth, with a neon outline and a lit band.
function buildPortal(glowTexture) {
  const group = new T.Group();
  const face = new T.Shape([new T.Vector2(-36,-1), new T.Vector2(36,-1), new T.Vector2(36,16), new T.Vector2(-36,16)]);
  face.holes.push(new T.Path(PROFILE.map(([x, y]) => new T.Vector2(x, y === 0 ? -.5 : y))));
  const wall = new T.Mesh(new T.ShapeGeometry(face), portalMaterial());
  group.add(wall);
  const neon = (color) => new T.MeshBasicMaterial({color, toneMapped: false});
  const colors = [0x2f5bff, 0x43cfed, 0xff3fa4, 0xff2a3c];
  for (let i = 1; i < PROFILE.length - 2; i++) {
    const [ax, ay] = PROFILE[i], [bx, by] = PROFILE[i + 1];
    // Offset the tube slightly outward from the opening.
    const length = Math.hypot(bx - ax, by - ay);
    const tube = new T.Mesh(new T.BoxGeometry(length + .2, .14, .14), neon(colors[i - 1]));
    tube.position.set((ax + bx) / 2 + Math.sign(ax + bx) * .2, (ay + by) / 2 + .2, .12);
    tube.rotation.z = Math.atan2(by - ay, bx - ax);
    group.add(tube);
  }
  for (const side of [-1, 1]) {
    const post = new T.Mesh(new T.BoxGeometry(.14, SHOULDER, .14), neon(side < 0 ? 0x2f5bff : 0xff2a3c));
    post.position.set(side * (WALL + .2), SHOULDER / 2, .12);
    group.add(post);
  }
  // A lit band across the lintel and a soft halo around it.
  const lintel = new T.Mesh(new T.BoxGeometry(26, .18, .1), neon(0xc061de));
  lintel.position.set(0, 10.2, .12);
  const halo = new T.Mesh(new T.PlaneGeometry(34, 6), new T.MeshBasicMaterial({map: glowTexture, color: 0x9d4cff,
    transparent: true, opacity: .5, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false}));
  halo.position.set(0, 9.4, .2);
  const cap = new T.Mesh(new T.BoxGeometry(72, .5, 1.2), new T.MeshBasicMaterial({color: 0x222a3a}));
  cap.position.set(0, 16.1, 0);
  group.add(lintel, halo, cap);
  return group;
}

export class FreewayTunnels {
  constructor(scene, glowTexture) {
    const columns = PROFILE.length;
    const positions = new Float32Array(ROWS * columns * 3);
    const cross = new Float32Array(ROWS * columns * 2);
    const meters = new Float32Array(ROWS * columns);
    const index = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < columns; c++) cross.set(PROFILE[c], (r * columns + c) * 2);
      if (r === ROWS - 1) continue;
      for (let c = 0; c < columns - 1; c++) {
        const a = r * columns + c, b = a + columns;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
    geometry.setAttribute('cross', new T.BufferAttribute(cross, 2));
    geometry.setAttribute('meters', new T.BufferAttribute(meters, 1));
    geometry.setIndex(index);
    this.tube = new T.Mesh(geometry, tunnelMaterial());
    this.tube.frustumCulled = false;
    this.portals = [buildPortal(glowTexture), buildPortal(glowTexture)];
    this.group = new T.Group();
    this.group.add(this.tube, ...this.portals);
    scene.add(this.group);
    this.enabled = true;
  }

  setVisible(visible) {
    this.enabled = visible;
    if (!visible) this.group.visible = false;
  }

  setFog(density) { this.tube.material.uniforms.fogDensity.value = density; }

  update(frame, distance) {
    const tunnel = this.enabled && tunnelNear(distance);
    this.group.visible = Boolean(tunnel);
    if (!tunnel) return;
    const {position, meters} = this.tube.geometry.attributes;
    const columns = PROFILE.length;
    const from = Math.max(tunnel.start, distance - VIEW_BEHIND), to = Math.min(tunnel.end, distance + VIEW_AHEAD);
    for (let r = 0; r < ROWS; r++) {
      const at = from + (to - from) * r / (ROWS - 1);
      for (let c = 0; c < columns; c++) {
        const [x, y] = PROFILE[c];
        const point = frame.point(x, at - distance);
        const i = r * columns + c;
        position.setXYZ(i, point.x, y, point.z);
        meters.setX(i, at);
      }
    }
    position.needsUpdate = true;
    meters.needsUpdate = true;
    [tunnel.start, tunnel.end].forEach((at, i) => {
      const portal = this.portals[i];
      const ahead = at - distance;
      portal.visible = ahead > -VIEW_BEHIND && ahead < VIEW_AHEAD + 40;
      if (!portal.visible) return;
      const point = frame.point(0, ahead);
      portal.position.set(point.x, 0, point.z);
      portal.rotation.y = point.yaw;
    });
  }
}
