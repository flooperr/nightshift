import * as T from './vendor/three.module.min.js';
import { MOUNTAIN_GRIP } from './driving.js';
import { MOUNTAIN_ROUTE, MOUNTAIN_STEP } from './mountain-route.js';

// Static landmarks for the canyon stage, placed once in map coordinates
// (X = east, Z = -north): curve warning signs, chevrons, boulders, a lake,
// valley mist and lit cabins.

const {data, start, corners} = MOUNTAIN_ROUTE;
const POINTS = data.length / 2;
const hash = n => ((Math.sin(n * 63.731 + 3.17) * 43758.5453) % 1 + 1) % 1;

function routeAt(s) {
  const t = Math.max(0, Math.min(POINTS - 1.001, (s - start) / MOUNTAIN_STEP));
  const i = Math.floor(t), f = t - i;
  const east = data[i*2] + (data[i*2+2] - data[i*2]) * f;
  const north = data[i*2+1] + (data[i*2+3] - data[i*2+1]) * f;
  const a = Math.max(0, i - 1), b = Math.min(POINTS - 1, i + 2);
  return {east, north, heading: Math.atan2(data[b*2] - data[a*2], data[b*2+1] - data[a*2+1])};
}

// A point `offset` meters right of the road center at route distance s.
function pose(s, offset) {
  const {east, north, heading} = routeAt(s);
  return {e: east + Math.cos(heading) * offset, n: north - Math.sin(heading) * offset, heading};
}

export function clearOfRoad(e, n, clearance) {
  for (let i = 0; i < POINTS; i += 2) {
    const de = data[i*2] - e, dn = data[i*2+1] - n;
    if (de * de + dn * dn < clearance * clearance) return false;
  }
  return true;
}

function distanceToRoad(e, n) {
  let best = Infinity;
  for (let i = 0; i < POINTS; i += 4) best = Math.min(best, Math.hypot(data[i*2] - e, data[i*2+1] - n));
  return best;
}

// Faces the driver arriving along heading h.
function place(object, e, y, n, heading) {
  object.position.set(e, y, -n);
  object.rotation.y = -heading;
  return object;
}

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const YELLOW = '#f0bd2a';
const signMaterial = map => new T.MeshStandardMaterial({map, emissiveMap: map, emissive: 0x2a2a2a,
  roughness: .45, transparent: true, alphaTest: .4, side: T.DoubleSide});

// Advisory speed for a corner, rounded down to 5 mph.
export function advisoryMph(radius) {
  const mph = Math.sqrt(MOUNTAIN_GRIP * .85 * radius) * 2.237;
  return Math.max(15, Math.floor(mph / 5) * 5);
}

function warningTexture(direction, hairpin, mph) {
  return canvasTexture(256, 400, c => {
    c.save();
    c.translate(128, 128);
    c.rotate(Math.PI / 4);
    c.fillStyle = '#151515';
    c.fillRect(-88, -88, 176, 176);
    c.fillStyle = YELLOW;
    c.fillRect(-80, -80, 160, 160);
    c.restore();
    c.save();
    c.translate(128, 128);
    c.scale(direction, 1);
    c.strokeStyle = '#151515';
    c.fillStyle = '#151515';
    c.lineWidth = 15;
    c.lineCap = 'round';
    c.beginPath();
    if (hairpin) {
      c.moveTo(-24, 52);
      c.lineTo(-24, -8);
      c.arc(4, -8, 28, Math.PI, 0);
      c.lineTo(32, 22);
      c.stroke();
      c.beginPath();
      c.moveTo(14, 18); c.lineTo(50, 18); c.lineTo(32, 46); c.closePath();
    } else {
      c.moveTo(-14, 56);
      c.lineTo(-14, 4);
      c.quadraticCurveTo(-14, -30, 22, -36);
      c.stroke();
      c.beginPath();
      c.moveTo(16, -58); c.lineTo(50, -36); c.lineTo(16, -14); c.closePath();
    }
    c.fill();
    c.restore();
    c.fillStyle = '#151515';
    c.fillRect(48, 272, 160, 118);
    c.fillStyle = YELLOW;
    c.fillRect(56, 280, 144, 102);
    c.fillStyle = '#151515';
    c.textAlign = 'center';
    c.font = '800 58px Barlow, Impact, sans-serif';
    c.fillText(String(mph), 128, 334);
    c.font = '700 30px Barlow, Impact, sans-serif';
    c.fillText('MPH', 128, 370);
  });
}

function chevronTexture(direction) {
  return canvasTexture(128, 160, c => {
    c.fillStyle = YELLOW;
    c.fillRect(0, 0, 128, 160);
    c.fillStyle = '#141414';
    c.translate(64, 80);
    c.scale(direction, 1);
    c.beginPath();
    c.moveTo(-40, -62); c.lineTo(-6, -62); c.lineTo(40, 0); c.lineTo(-6, 62); c.lineTo(-40, 62); c.lineTo(6, 0);
    c.closePath();
    c.fill();
  });
}

function addSigns(group) {
  const steel = new T.MeshStandardMaterial({color: 0x7d838a, metalness: .5, roughness: .5});
  const postGeometry = new T.BoxGeometry(.09, 1, .09);
  const warnings = new Map();
  const chevronGeometry = new T.PlaneGeometry(.6, .76);
  const chevronMaterials = {1: signMaterial(chevronTexture(1)), [-1]: signMaterial(chevronTexture(-1))};
  for (const corner of corners) {
    if (corner.radius > 100) continue;
    // Warning sign on the right, before the corner.
    const hairpin = corner.radius <= 40;
    const mph = advisoryMph(corner.radius);
    const key = [corner.direction, hairpin, mph].join('/');
    if (!warnings.has(key)) warnings.set(key, signMaterial(warningTexture(corner.direction, hairpin, mph)));
    const sign = pose(corner.start - 75, 5.35);
    const panel = new T.Mesh(new T.PlaneGeometry(1.15, 1.8), warnings.get(key));
    group.add(place(panel, sign.e, 2.25, sign.n, sign.heading));
    const post = new T.Mesh(postGeometry, steel);
    post.scale.y = 2.6;
    group.add(place(post, sign.e, .25, sign.n, sign.heading));
    if (corner.radius > 60) continue;
    // Chevrons around the outside of tight corners.
    const outside = -corner.direction;
    const length = corner.end - corner.start;
    const count = Math.min(11, Math.max(3, Math.round(length / 13)));
    for (let i = 0; i < count; i++) {
      const s = corner.start + 4 + (length - 8) * i / Math.max(1, count - 1);
      const at = pose(s, outside > 0 ? 4.95 : -4.72);
      const board = new T.Mesh(chevronGeometry, chevronMaterials[corner.direction]);
      group.add(place(board, at.e, 1.32, at.n, at.heading));
      const stem = new T.Mesh(postGeometry, steel);
      group.add(place(stem, at.e, .5, at.n, at.heading));
    }
  }
}

function addBoulders(group) {
  const rocks = [];
  let seed = 11;
  const random = () => hash(seed++);
  for (let s = -150; s < MOUNTAIN_ROUTE.length + 150; s += 7) {
    if (random() < .45) continue;
    const side = random() < .5 ? -1 : 1;
    const offset = side < 0 ? 6.2 + random() * 6 : 6.5 + random() * 9;
    const at = pose(s + random() * 5, offset * side);
    if (!clearOfRoad(at.e, at.n, 6)) continue;
    const y = side < 0 ? (offset - 5) * 1.5 - .6 : -.4 - (offset - 4.75) * 1.25;
    rocks.push({...at, y, size: .45 + random() ** 2 * 1.7, spin: random() * 6});
  }
  const mesh = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0),
    new T.MeshStandardMaterial({color: 0x57524c, roughness: 1, flatShading: true}), rocks.length);
  const calc = new T.Object3D();
  rocks.forEach((rock, i) => {
    calc.position.set(rock.e, rock.y + rock.size * .45, -rock.n);
    calc.rotation.set(rock.spin, rock.spin * 2.3, rock.spin * .7);
    calc.scale.set(rock.size * 1.25, rock.size * .8, rock.size);
    calc.updateMatrix();
    mesh.setMatrixAt(i, calc.matrix);
  });
  mesh.frustumCulled = false;
  group.add(mesh);
}

// The clearest spot in the valley within view of the road.
export function lakeSite() {
  let best = null;
  for (let i = 0; i < POINTS; i += 60) {
    for (const angle of [0, 1.2, 2.4, 3.6, 4.8]) {
      for (const reach of [320, 420, 520]) {
        const e = data[i*2] + Math.cos(angle) * reach, n = data[i*2+1] + Math.sin(angle) * reach;
        const clear = distanceToRoad(e, n);
        if (clear > 240 && clear < 460 && (!best || clear > best.clear)) best = {e, n, clear};
      }
    }
  }
  return best;
}

function addLake(group) {
  const site = lakeSite();
  if (!site) return null;
  const radius = Math.min(300, site.clear - 110);
  const material = new T.ShaderMaterial({
    uniforms: {time: {value: 0}, radius: {value: radius}},
    vertexShader: `
      varying vec2 spot;
      void main(){spot=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader: `
      uniform float time,radius;
      varying vec2 spot;
      float h(vec2 q){return fract(sin(dot(q,vec2(12.9898,78.233)))*43758.5453);}
      void main(){
        float r=length(spot)/radius;
        // The water mirrors the night sky, so it reads lighter than the land.
        vec3 color=mix(vec3(.075,.095,.17),vec3(.12,.14,.23),smoothstep(.3,1.,r));
        vec2 cell=floor(spot*vec2(.05,.09)+vec2(time*.12,time*.05));
        float glint=step(.93,h(cell))*(.45+.55*sin(time*2.6+h(cell+3.)*40.));
        color+=vec3(.6,.7,.9)*max(glint,0.)*.85;
        // A broad streak of moonlight rippling across the water.
        float streak=exp(-pow(spot.x/radius*2.6+.3,2.))*(.55+.45*sin(spot.y*.12+time*1.1));
        color+=vec3(.26,.32,.46)*streak;
        color=mix(color,vec3(.09,.1,.16),smoothstep(.93,1.,r));
        gl_FragColor=vec4(color,1.);
      }
    `,
  });
  const lake = new T.Mesh(new T.CircleGeometry(radius, 64), material);
  lake.rotation.x = -Math.PI / 2;
  lake.scale.set(1.35, .8, 1);
  lake.position.set(site.e, -19.6, -site.n);
  lake.frustumCulled = false;
  group.add(lake);
  return material;
}

function addMist(group, glowTexture) {
  let seed = 41;
  const random = () => hash(seed++);
  let made = 0;
  for (let i = 0; i < POINTS && made < 18; i += 37) {
    const angle = random() * 6.283, reach = 90 + random() * 260;
    const e = data[i*2] + Math.cos(angle) * reach, n = data[i*2+1] + Math.sin(angle) * reach;
    if (!clearOfRoad(e, n, 70)) continue;
    const mist = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({map: glowTexture,
      color: 0x8f98bf, transparent: true, opacity: .2 + random() * .12, depthWrite: false}));
    mist.rotation.x = -Math.PI / 2;
    const size = 220 + random() * 220;
    mist.scale.set(size * 1.6, size, 1);
    mist.position.set(e, -15 + random() * 6, -n);
    mist.frustumCulled = false;
    group.add(mist);
    made++;
  }
}

function addCabins(group, glowTexture) {
  const wood = new T.MeshStandardMaterial({color: 0x3b2b21, roughness: .9});
  const roof = new T.MeshStandardMaterial({color: 0x1f1a18, roughness: .8, flatShading: true});
  const window = new T.MeshBasicMaterial({color: 0xffbf6e});
  const glow = new T.MeshBasicMaterial({map: glowTexture, color: 0xffa955, transparent: true, opacity: .55,
    depthWrite: false, blending: T.AdditiveBlending});
  const body = new T.BoxGeometry(6, 3.2, 4.6);
  const top = new T.ConeGeometry(4.6, 2.4, 4);
  const pane = new T.PlaneGeometry(.9, .8);
  const halo = new T.PlaneGeometry(9, 6);
  let seed = 77;
  const random = () => hash(seed++);
  for (let s = 180; s < MOUNTAIN_ROUTE.length; s += 330 + random() * 180) {
    const offset = 24 + random() * 14;
    const at = pose(s, -offset);
    if (!clearOfRoad(at.e, at.n, 20)) continue;
    const cabin = new T.Group();
    const y = 13 + (offset - 16) * .35;
    const house = new T.Mesh(body, wood);
    house.position.y = 1.6;
    const cap = new T.Mesh(top, roof);
    cap.position.y = 4.4;
    cap.rotation.y = Math.PI / 4;
    cabin.add(house, cap);
    for (const x of [-1.5, 1.5]) {
      const light = new T.Mesh(pane, window);
      light.position.set(x, 1.7, 2.31);
      cabin.add(light);
    }
    const shine = new T.Mesh(halo, glow);
    shine.position.set(0, 1.8, 2.6);
    cabin.add(shine);
    // Face the road.
    cabin.position.set(at.e, y, -at.n);
    cabin.rotation.y = Math.PI / 2 - at.heading;
    group.add(cabin);
  }
}

export function addLandmarks(group, glowTexture) {
  addSigns(group);
  addBoulders(group);
  addMist(group, glowTexture);
  addCabins(group, glowTexture);
  return {lake: addLake(group)};
}
