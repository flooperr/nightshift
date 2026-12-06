import * as T from './vendor/three.module.min.js';
import { MOUNTAIN_RAIL } from './driving.js';
import { MOUNTAIN_ROUTE, MOUNTAIN_STEP } from './mountain-route.js';
import { addLandmarks } from './mountain-landmarks.js';

// Scenery for the Mountain stage. Everything near the road is rebuilt every
// frame from the route frame, on a grid anchored to route distance so that
// rocks and posts never swim. Distant scenery (trees, valley lights) lives in
// a group placed in map coordinates and moved with the route frame.

const ROW = 2.5;
const ROWS = 232;
const BEHIND = 70;
const ROAD_HALF = 4.75;
const POST_GAP = 4;
const MARKER_GAP = 16;
const hash = n => ((Math.sin(n * 91.345 + 7.13) * 47453.5453) % 1 + 1) % 1;

function ribbon(columns, material) {
  const geometry = new T.BufferGeometry();
  const count = (ROWS + 1) * columns;
  geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('uv', new T.BufferAttribute(new Float32Array(count * 2), 2));
  const index = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < columns - 1; c++) {
      const a = r * columns + c, b = a + columns;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  geometry.setIndex(index);
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

function roadTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const c = canvas.getContext('2d');
  c.fillStyle = '#2a2d33';
  c.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 9000; i++) {
    const v = 30 + Math.random() * 34;
    c.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    c.fillRect(Math.random() * 256, Math.random() * 512, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  const u = x => (x / ROAD_HALF * .5 + .5) * 256;
  // Worn tire tracks in each lane.
  c.fillStyle = 'rgba(14,15,19,.35)';
  for (const x of [-2.75, -.85, .85, 2.75]) c.fillRect(u(x) - 9, 0, 18, 512);
  // Gravel shoulders outside the edge lines.
  c.fillStyle = '#383632';
  c.fillRect(0, 0, u(-4.05), 512);
  c.fillRect(u(4.05), 0, 256 - u(4.05), 512);
  c.fillStyle = '#e8e6df';
  for (const x of [-3.8, 3.8]) c.fillRect(u(x) - 3, 0, 6, 512);
  c.fillStyle = '#e2b13c';
  for (const x of [-.13, .13]) c.fillRect(u(x) - 2.5, 0, 5, 512);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapT = T.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

// Trees and valley lights in map coordinates, kept clear of every part of the road.
function placeScenery() {
  const {data, start} = MOUNTAIN_ROUTE;
  const points = data.length / 2;
  const near = (east, north, clearance) => {
    for (let i = 0; i < points; i += 3) {
      const dx = data[i * 2] - east, dz = data[i * 2 + 1] - north;
      if (dx * dx + dz * dz < clearance * clearance) return true;
    }
    return false;
  };
  const trees = [], lights = [];
  let seed = 1;
  const random = () => hash(seed++);
  for (let i = 4; i < points - 4; i += 3) {
    const east = data[i * 2], north = data[i * 2 + 1];
    const de = data[i * 2 + 2] - data[i * 2 - 2], dn = data[i * 2 + 3] - data[i * 2 - 1];
    const length = Math.hypot(de, dn) || 1;
    const rightE = dn / length, rightN = -de / length;
    for (const side of [-1, 1]) {
      if (random() < .35) continue;
      const offset = side < 0 ? 16 + random() * 34 : 9 + random() * 30;
      const e = east + rightE * offset * side + (random() - .5) * 4;
      const n = north + rightN * offset * side + (random() - .5) * 4;
      if (near(e, n, side < 0 ? 15 : 8.5)) continue;
      const ground = side < 0 ? 13 + (offset - 16) * .35 : Math.max(-19, -2.5 - (offset - 9) * .9);
      trees.push({e, n, y: ground, height: 7 + random() * 7, radius: 1.5 + random() * 1.3});
    }
    if ((i - 4) % 9 === 0 && random() < .8) {
      const offset = 90 + random() * 500;
      const e = east + rightE * offset, n = north + rightN * offset;
      if (!near(e, n, 70)) lights.push({e, n});
    }
  }
  return {trees, lights, start};
}

export class MountainScenery {
  constructor(scene, glowTexture) {
    this.group = new T.Group();
    this.group.visible = false;
    scene.add(this.group);

    this.road = ribbon(2, new T.MeshStandardMaterial({map: roadTexture(), roughness: .62, metalness: .05}));
    this.road.receiveShadow = false;
    this.rail = ribbon(3, new T.MeshStandardMaterial({color: 0xa3adb8, metalness: .65, roughness: .32, side: T.DoubleSide}));
    this.wall = ribbon(7, new T.MeshStandardMaterial({color: 0x332f2b, roughness: 1, flatShading: true}));
    this.drop = ribbon(3, new T.MeshStandardMaterial({color: 0x2a2b26, roughness: 1, flatShading: true}));
    this.group.add(this.road, this.rail, this.wall, this.drop);

    const capacity = Math.ceil(ROWS * ROW / POST_GAP) + 2;
    this.posts = new T.InstancedMesh(new T.BoxGeometry(.14, .82, .14),
      new T.MeshStandardMaterial({color: 0x6e757d, metalness: .4, roughness: .5}), capacity);
    this.reflectors = new T.InstancedMesh(new T.BoxGeometry(.07, .11, .07),
      new T.MeshBasicMaterial({color: 0xffb54a}), capacity);
    this.markers = new T.InstancedMesh(new T.BoxGeometry(.11, 1.05, .11),
      new T.MeshStandardMaterial({color: 0xd8dde2, roughness: .6}), capacity);
    this.markerTops = new T.InstancedMesh(new T.BoxGeometry(.12, .16, .12),
      new T.MeshBasicMaterial({color: 0xf1f6ff}), capacity);
    for (const mesh of [this.posts, this.reflectors, this.markers, this.markerTops]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
    }

    // Map-space scenery.
    this.mapGroup = new T.Group();
    this.group.add(this.mapGroup);
    const {trees, lights} = placeScenery();
    const pines = new T.InstancedMesh(new T.ConeGeometry(1, 1, 7),
      new T.MeshLambertMaterial({color: 0x13201a}), trees.length);
    const trunks = new T.InstancedMesh(new T.CylinderGeometry(.18, .24, 1, 5),
      new T.MeshLambertMaterial({color: 0x2a1f18}), trees.length);
    const calc = new T.Object3D();
    trees.forEach((tree, i) => {
      calc.position.set(tree.e, tree.y + 1.2 + tree.height / 2, -tree.n);
      calc.scale.set(tree.radius, tree.height, tree.radius);
      calc.rotation.set(0, i, 0);
      calc.updateMatrix();
      pines.setMatrixAt(i, calc.matrix);
      calc.position.set(tree.e, tree.y + .7, -tree.n);
      calc.scale.set(1, 1.6, 1);
      calc.updateMatrix();
      trunks.setMatrixAt(i, calc.matrix);
    });
    const valley = new T.Mesh(new T.PlaneGeometry(5000, 5000),
      new T.MeshBasicMaterial({color: 0x07090f}));
    valley.rotation.x = -Math.PI / 2;
    valley.position.set(-500, -20, -1000);
    const positions = new Float32Array(lights.length * 3), colors = new Float32Array(lights.length * 3);
    const tint = new T.Color();
    lights.forEach(({e, n}, i) => {
      positions.set([e, -18.5, -n], i * 3);
      tint.setHSL(.08 + hash(i) * .06, .8, .55 + hash(i + 9) * .25);
      colors.set([tint.r, tint.g, tint.b], i * 3);
    });
    const points = new T.BufferGeometry();
    points.setAttribute('position', new T.BufferAttribute(positions, 3));
    points.setAttribute('color', new T.BufferAttribute(colors, 3));
    const town = new T.Points(points, new T.PointsMaterial({size: 18, map: glowTexture, vertexColors: true,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false}));
    town.frustumCulled = false;
    for (const mesh of [pines, trunks, valley]) mesh.frustumCulled = false;
    this.mapGroup.add(pines, trunks, valley, town);
    this.landmarks = addLandmarks(this.mapGroup, glowTexture);
  }

  set visible(on) { this.group.visible = on; }

  update(frame, distance, clock = 0) {
    if (this.landmarks.lake) this.landmarks.lake.uniforms.time.value = clock;
    const base = Math.floor((distance - BEHIND) / ROW);
    const rows = [];
    for (let r = 0; r <= ROWS; r++) {
      const along = (base + r) * ROW;
      rows.push({along, ahead: along - distance, index: base + r});
    }
    this.fill(this.road, 2, rows, (row, c) => {
      const x = c ? ROAD_HALF : -ROAD_HALF;
      return [x, 0, c, row.along / 9];
    }, frame);
    this.fill(this.rail, 3, rows, (row, c) => {
      const lip = [[.34, 0], [.56, .05], [.78, 0]][c];
      return [MOUNTAIN_RAIL + .15 + lip[1], lip[0], c / 2, row.along / 4];
    }, frame);
    // The cut slope on the left climbs away from the road in rough ledges.
    // Columns run from the top down so the faces point toward the road.
    const shape = [[-14.5, 14], [-11.6, 12.2], [-9.4, 9.6], [-7.6, 6.4], [-5.9, 3.2], [-5.1, .9], [-4.85, 0]];
    this.fill(this.wall, 7, rows, (row, c) => {
      const [x, y] = shape[c];
      const height = 6 - c;
      const rough = height === 0 ? 0 : (hash(row.index * 7 + height) - .5) * (.5 + height * .25);
      const lift = height === 0 ? 0 : (hash(row.index * 3 + height * 11) - .5) * .9 * height / 3;
      return [x - rough, y + lift, c / 6, row.along / 6];
    }, frame);
    // Beyond the rail the ground falls away toward the valley.
    this.fill(this.drop, 3, rows, (row, c) => {
      const [x, y] = [[ROAD_HALF, -.02], [6.8, -2.4], [11, -9]][c];
      return [x + (c ? (hash(row.index + c * 5) - .5) * .8 : 0), y, c / 2, row.along / 6];
    }, frame);

    for (const mesh of [this.posts, this.reflectors, this.markers, this.markerTops]) mesh.count = 0;
    const firstPost = Math.ceil((distance - BEHIND) / POST_GAP) * POST_GAP;
    const end = distance - BEHIND + ROWS * ROW;
    const calc = this.calc ??= new T.Object3D();
    const place = (mesh, x, y, ahead, yaw) => {
      const point = frame.point(x, ahead);
      calc.position.set(point.x, y, point.z);
      calc.rotation.set(0, yaw ?? point.yaw, 0);
      calc.updateMatrix();
      mesh.setMatrixAt(mesh.count++, calc.matrix);
    };
    for (let along = firstPost; along < end; along += POST_GAP) {
      const ahead = along - distance;
      place(this.posts, MOUNTAIN_RAIL + .3, .41, ahead);
      if (along % MARKER_GAP === 0) {
        place(this.reflectors, MOUNTAIN_RAIL + .22, .6, ahead);
        place(this.markers, -4.6, .52, ahead);
        place(this.markerTops, -4.6, 1.0, ahead);
      }
    }
    for (const mesh of [this.posts, this.reflectors, this.markers, this.markerTops]) {
      mesh.instanceMatrix.needsUpdate = true;
    }

    // Place map-space scenery: map (east, north) -> local frame.
    const [east, north] = frame.origin, heading = frame.heading;
    const cos = Math.cos(heading), sin = Math.sin(heading);
    this.mapGroup.rotation.y = heading;
    this.mapGroup.position.set(-east * cos + north * sin, 0, east * sin + north * cos);
  }

  fill(mesh, columns, rows, vertex, frame) {
    const {position, uv} = mesh.geometry.attributes;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < columns; c++) {
        const [x, y, u, v] = vertex(row, c);
        const point = frame.point(x, row.ahead);
        const i = r * columns + c;
        position.setXYZ(i, point.x, y, point.z);
        uv.setXY(i, u, v);
      }
    }
    position.needsUpdate = true;
    uv.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }
}
