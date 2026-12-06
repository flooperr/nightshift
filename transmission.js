import { mphToMetersPerSecond } from './units.js';

export const REDLINE_RPM = 7500;
export const TACH_MAX_RPM = 10000;
// Close-ratio gearing for Nightshift. Ninth is an overdrive above the road-speed cap.
export const GEAR_SPEED_LIMITS = [31,48,65,83,101,119,135,150,168].map(mphToMetersPerSecond);
const GEAR_PULL = [1,1,1,.98,.96,.94,.92,.90,.79];
const RPM_PER_MPS = GEAR_SPEED_LIMITS.map(limit=>REDLINE_RPM/limit);
const TOP_GEAR = GEAR_SPEED_LIMITS.length;

// topSpeed: the car's speed cap. When it is above ninth gear's limit (the
// unlocked cap), ninth stretches to reach it.
export function engineRpm(speed, gear, throttle, topSpeed=0) {
  const idle = gear===1 && throttle ? 1800 : 850;
  const perMps = gear===TOP_GEAR && topSpeed>GEAR_SPEED_LIMITS[TOP_GEAR-1] ? REDLINE_RPM/topSpeed : RPM_PER_MPS[gear-1];
  return Math.round(Math.min(REDLINE_RPM,Math.max(idle,speed*perMps)));
}

// The automatic uses eight gears, or all nine with the overdrive unlocked.
export function gearForSpeed(speed, overdrive=false) {
  const top = overdrive ? TOP_GEAR : TOP_GEAR-1;
  const next = GEAR_SPEED_LIMITS.findIndex(limit=>speed<limit);
  return next<0 ? top : Math.min(top,next+1);
}

export function throttleAcceleration(speed, gear, engine, drag, overdrive=false) {
  const offset = gear-gearForSpeed(speed,overdrive);
  const pull = engine*GEAR_PULL[gear-1]-drag;
  if(offset<=0) return pull;
  if(offset===1) return Math.max(0,pull)*.35;
  if(offset===2) return Math.max(0,pull)*.14;
  if(offset===3) return 0;
  return -drag;
}
