export const DRIVER_SEAT_X = -.43;
export const COCKPIT_PULLBACK = .14;

export function cockpitFov(speedRatio,motion,motionScale=1) {
  const speed=Math.max(0,Math.min(1,speedRatio));
  const expansion=25*speed*(.62+.38*speed);
  return 63+expansion*motionScale+3.7*motion;
}

// Keep the freeway ahead in view while still giving steering some visual weight.
const MAX_STEER_VIEW = .18;
const YAW_RESPONSE = 11;

export function cockpitAim(roadYaw,carHeading) {
  const turn=carHeading*.36;
  return roadYaw+Math.max(-MAX_STEER_VIEW,Math.min(MAX_STEER_VIEW,turn));
}

export function followCockpitYaw(current,target,dt) {
  const delta=target-current;
  const shortestTurn=Math.atan2(Math.sin(delta),Math.cos(delta));
  return current+shortestTurn*(1-Math.exp(-YAW_RESPONSE*dt));
}
