import { mphToMetersPerSecond } from './units.js';

export const REDLINE_RPM = 7500;
export const TACH_MAX_RPM = 10000;
// Close-ratio gearing for Nightshift. Ninth is an overdrive above the road-speed cap.
export const GEAR_SPEED_LIMITS = [31,48,65,83,101,119,135,150,168].map(mphToMetersPerSecond);
const GEAR_PULL = [1,1,1,.98,.96,.94,.92,.90,.79];
const RPM_PER_MPS = GEAR_SPEED_LIMITS.map(limit=>REDLINE_RPM/limit);

export function engineRpm(speed, gear, throttle) {
  const idle = gear===1 && throttle ? 1800 : 850;
  return Math.round(Math.min(REDLINE_RPM,Math.max(idle,speed*RPM_PER_MPS[gear-1])));
}

export function gearForSpeed(speed) {
  const next = GEAR_SPEED_LIMITS.findIndex(limit=>speed<limit);
  return next<0 ? 8 : Math.min(8,next+1);
}

export function throttleAcceleration(speed, gear, engine, drag) {
  const offset = gear-gearForSpeed(speed);
  const pull = engine*GEAR_PULL[gear-1]-drag;
  if(offset<=0) return pull;
  if(offset===1) return Math.max(0,pull)*.35;
  if(offset===2) return Math.max(0,pull)*.14;
  if(offset===3) return 0;
  return -drag;
}
