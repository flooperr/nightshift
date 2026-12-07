import * as T from './vendor/three.module.min.js';

// Floating name and distance tags over friends' cars in online rooms. They live
// on their own layer so only the main camera sees them, never the mirrors.
export const NAMETAG_LAYER = 4;
const WIDTH = 256, HEIGHT = 122;
const FEET_PER_METER = 3.28084, METERS_PER_MILE = 1609.344;

// The gap to a friend: feet up close, miles further out.
export function gapText(s) {
  const gap = Math.abs(s);
  if (gap < 4) return 'ALONGSIDE';
  const amount = gap < 160 ? Math.round(gap * FEET_PER_METER / 10) * 10 + ' ft' : (gap / METERS_PER_MILE).toFixed(2) + ' mi';
  return amount + (s > 0 ? ' AHEAD' : ' BEHIND');
}

function drawTag(ctx, name, color, gap, driven) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  ctx.beginPath();
  ctx.roundRect(6, 6, WIDTH - 12, HEIGHT - 24, 14);
  ctx.fillStyle = '#050a12f0';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.stroke();
  // Pointer down to the car.
  ctx.beginPath();
  ctx.moveTo(WIDTH / 2 - 10, HEIGHT - 18);
  ctx.lineTo(WIDTH / 2, HEIGHT - 5);
  ctx.lineTo(WIDTH / 2 + 10, HEIGHT - 18);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = '700 28px Space, system-ui, sans-serif';
  ctx.fillStyle = color;
  ctx.fillText(name, WIDTH / 2, 38, WIDTH - 32);
  ctx.font = '700 19px Space, system-ui, sans-serif';
  ctx.fillStyle = '#dbe9f5';
  ctx.fillText(gap, WIDTH / 2, 64, WIDTH - 32);
  ctx.font = '600 15px Space, system-ui, sans-serif';
  ctx.fillStyle = '#8fa6ba';
  ctx.fillText(driven + ' MI DRIVEN', WIDTH / 2, 86, WIDTH - 32);
}

export class Nametags {
  constructor(scene) {
    this.group = new T.Group();
    this.group.layers.set(NAMETAG_LAYER);
    scene.add(this.group);
    this.tags = new Map();
  }

  tag(id) {
    let tag = this.tags.get(id);
    if (!tag) {
      const canvas = document.createElement('canvas');
      canvas.width = WIDTH;
      canvas.height = HEIGHT;
      const texture = new T.CanvasTexture(canvas);
      texture.colorSpace = T.SRGBColorSpace;
      const sprite = new T.Sprite(new T.SpriteMaterial({map: texture, transparent: true,
        depthWrite: false, depthTest: false, sizeAttenuation: false, toneMapped: false, fog: false}));
      sprite.layers.set(NAMETAG_LAYER);
      sprite.center.set(.5, 0);
      sprite.renderOrder = 10;
      this.group.add(sprite);
      tag = {sprite, texture, ctx: canvas.getContext('2d'), key: ''};
      this.tags.set(id, tag);
    }
    return tag;
  }

  // entries: [{id, name, color, s, distance, x, y, z}] in scene coordinates.
  update(entries) {
    const seen = new Set();
    for (const entry of entries) {
      const tag = this.tag(entry.id);
      seen.add(entry.id);
      const gap = gapText(entry.s), driven = (entry.distance / METERS_PER_MILE).toFixed(2);
      const key = [entry.name, entry.color, gap, driven].join('|');
      if (key !== tag.key) {
        drawTag(tag.ctx, entry.name || 'Driver', entry.color, gap, driven);
        tag.texture.needsUpdate = true;
        tag.key = key;
      }
      // A steady on-screen size, a little smaller far away, and a fade at range.
      const far = Math.min(1, Math.abs(entry.s) / 400);
      const height = .15 - far * .05;
      tag.sprite.scale.set(height * WIDTH / HEIGHT, height, 1);
      tag.sprite.position.set(entry.x, entry.y, entry.z);
      tag.sprite.material.opacity = 1 - far * .35;
      tag.sprite.visible = true;
    }
    for (const [id, tag] of this.tags) {
      if (seen.has(id)) continue;
      tag.sprite.removeFromParent();
      tag.texture.dispose();
      tag.sprite.material.dispose();
      this.tags.delete(id);
    }
  }
}
