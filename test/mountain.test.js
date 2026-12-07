import test from 'node:test';
import assert from 'node:assert/strict';
import { Drive, MOUNTAIN_LANE, MOUNTAIN_RAIL, MOUNTAIN_GRIP as GRIP, MOUNTAIN_LOCK } from '../driving.js';
import { setTrack, routeCurvature, routeHeading, ROUTE_LENGTH as freewayLength } from '../route.js';
import * as route from '../route.js';
import { MOUNTAIN_ROUTE, MOUNTAIN_STEP } from '../mountain-route.js';

const idle = {throttle:false, brake:false, steer:0};

function mountainDrive() {
  setTrack('mountain');
  const drive = new Drive(() => .4);
  drive.reset(0, 'mountain');
  return drive;
}

// A tidy driver: brakes for the tightest corner in the next 60 m and steers
// to hold the right lane.
function botInput(drive, margin = .8) {
  let tightest = 0;
  for (let a = 0; a < 60; a += 4) tightest = Math.max(tightest, Math.abs(routeCurvature(drive.distance + a)));
  const target = Math.sqrt(GRIP * margin / Math.max(tightest, 1e-4));
  const want = routeCurvature(drive.distance + 3) - (drive.x - MOUNTAIN_LANE) * .02 - drive.yaw * .5;
  const lock = Math.min(MOUNTAIN_LOCK, GRIP / Math.max(1, drive.speed ** 2));
  return {throttle:drive.speed < target, brake:drive.speed > target + 2, steer:Math.max(-1, Math.min(1, want / lock))};
}

test('the canyon road never crosses or crowds itself', () => {
  const data = MOUNTAIN_ROUTE.data, points = data.length / 2;
  let closest = Infinity;
  for (let i = 0; i < points; i += 2) {
    for (let j = i + 70; j < points; j += 2) {
      closest = Math.min(closest, Math.hypot(data[i*2] - data[j*2], data[i*2+1] - data[j*2+1]));
    }
  }
  assert.ok(closest > 40, `closest approach ${closest.toFixed(1)} m`);
  assert.ok(MOUNTAIN_ROUTE.length > 3 * 1609);
  assert.equal(MOUNTAIN_STEP, 2);
});

test('the track switch swaps route length and geometry and switches back', () => {
  setTrack('mountain');
  assert.equal(route.ROUTE_LENGTH, MOUNTAIN_ROUTE.length);
  assert.equal(route.activeTrack, 'mountain');
  // The stage includes hairpins tighter than 40 m radius.
  let tightest = 0;
  for (let s = 0; s < MOUNTAIN_ROUTE.length; s += 5) tightest = Math.max(tightest, Math.abs(routeCurvature(s)));
  assert.ok(tightest > 1 / 40);
  setTrack('freeway');
  assert.equal(route.ROUTE_LENGTH, freewayLength);
  assert.ok(Math.abs(routeCurvature(5000)) < .01);
});

test('a tidy driver completes the stage on pure grip without touching a rail', () => {
  const drive = mountainDrive();
  assert.equal(drive.traffic.length, 0);
  assert.equal(drive.x, MOUNTAIN_LANE);
  let scrapes = 0;
  for (let i = 0; i < 120 * 400 && !drive.end; i++) {
    drive.step(1/120, botInput(drive));
    scrapes += drive.events.splice(0).filter(event => event.type === 'scrape').length;
  }
  assert.equal(drive.end, 'STAGE COMPLETE');
  assert.equal(scrapes, 0);
  assert.ok(drive.runTime > 120 && drive.runTime < 300, `stage time ${drive.runTime.toFixed(1)} s`);
  setTrack('freeway');
});

test('the car keeps its heading in a bend until steered, and the rail stops it', () => {
  const drive = mountainDrive();
  // Find the first hairpin and arrive at it in the lane at speed.
  let start = 0;
  while (Math.abs(routeCurvature(start + 30)) < 1 / 40) start += 2;
  drive.distance = start;
  drive.speed = 18;
  const heading = routeHeading(start) + drive.heading;
  let hit;
  for (let i = 0; i < 600 && !hit; i++) {
    drive.step(1/120, idle);
    hit = drive.events.find(event => event.type === 'scrape');
    if (!hit) assert.ok(Math.abs(routeHeading(drive.distance) + drive.heading - heading) < 1e-6);
  }
  assert.ok(hit, 'the car should run wide into the rail');
  assert.ok(Math.abs(drive.x) <= MOUNTAIN_RAIL);
  assert.ok(drive.speed < 18);
  setTrack('freeway');
});

test('tire grip limits how tight the car can turn at speed', () => {
  const turnRate = speed => {
    const drive = mountainDrive();
    drive.distance = 20;
    drive.x = -3;
    drive.speed = speed;
    drive.gear = 9;
    for (let i = 0; i < 60; i++) drive.step(1/120, {...idle, steer:1});
    return drive.yaw;
  };
  const slow = turnRate(15), fast = turnRate(40);
  assert.ok(slow > 0 && fast > 0);
  // Lateral acceleration (speed x yaw rate) is capped by grip, so a car going
  // much faster turns far less sharply.
  assert.ok(fast < slow * .7);
  setTrack('freeway');
});

test('Mountain Manual keeps the gearbox manual from the start', () => {
  const drive = mountainDrive();
  assert.equal(drive.automatic, true);
  drive.reset(0, 'mountain', {manual: true});
  assert.equal(drive.manualOnly, true);
  assert.equal(drive.automatic, false);
  drive.speed = 20;
  drive.gear = 1;
  for (let i = 0; i < 240; i++) drive.step(1/120, {...idle, throttle: true});
  assert.equal(drive.gear, 1, 'no automatic upshifts');
  assert.ok(drive.shift(1));
  assert.equal(drive.gear, 2);
  // Manual is a mountain option only.
  drive.reset(0, 'casual', {manual: true});
  assert.equal(drive.manualOnly, false);
  setTrack('freeway');
});

test('hairpins can be taken faster than before and warning signs post a fitting speed', async () => {
  const {advisoryMph, lakeSite, clearOfRoad} = await import('../mountain-landmarks.js');
  const hairpinMph = Math.sqrt(GRIP * 30) * 2.237;
  assert.ok(hairpinMph > 50, `hairpin limit ${hairpinMph.toFixed(1)} mph`);
  assert.ok(advisoryMph(30) < hairpinMph);
  assert.ok(advisoryMph(30) <= advisoryMph(60));
  assert.equal(advisoryMph(60) % 5, 0);
  const lake = lakeSite();
  assert.ok(lake, 'the valley has a lake');
  assert.ok(clearOfRoad(lake.e, lake.n, 200));
});

test('nametags show the gap to a friend in feet up close and miles further out', async () => {
  const {gapText} = await import('../nametags.js');
  assert.equal(gapText(1), 'ALONGSIDE');
  assert.equal(gapText(30), '100 ft AHEAD');
  assert.equal(gapText(-1609.344), '1.00 mi BEHIND');
});

test('freeway tunnels stay clear of signs, exits and cash ramps', async () => {
  const {FREEWAY_TUNNELS, tunnelAt} = await import('../freeway-tunnels.js');
  const {ROUTE_SIGNS} = await import('../route.js');
  const {CASH_RAMPS} = await import('../cash-run.js');
  assert.ok(FREEWAY_TUNNELS.length >= 6);
  for (const sign of ROUTE_SIGNS) assert.equal(tunnelAt(sign.at, 100), undefined);
  for (const ramp of CASH_RAMPS) assert.ok(FREEWAY_TUNNELS.every(t => t.end < ramp.start - 100 || t.start > ramp.finish + 100));
});
