// Left housing outline in screen coordinates. The right housing reflects it horizontally.
const outline = [
  [.020,.390],[.085,.235],[.270,.130],[.805,.055],[.935,.100],
  [.985,.235],[.982,.633],[.922,.835],[.817,.928],[.395,.915],
  [.180,.810],[.072,.670],[.020,.515],
];
const inset = (xScale,yScale) => outline.map(([x,y])=>[
  (.5+(x-.5)*xScale),(.5+(y-.5)*yScale),
]);
const bezel = inset(.95,.89);
const glass = inset(.924,.832);

function cssPoints(points, right) {
  return points.map(([x,y])=>`${((right?1-x:x)*100).toFixed(4)}% ${(y*100).toFixed(4)}%`).join(', ');
}

function cssRing(outer, inner, right) {
  const joined=[...outer,outer[0],...inner,inner[0]];
  return `polygon(evenodd, ${cssPoints(joined,right)})`;
}

export function styleMirror(canvas, right) {
  const css=canvas.parentElement.style;
  css.setProperty('--mirror-shell',cssRing(outline,glass,right));
  css.setProperty('--mirror-bezel',cssRing(bezel,glass,right));
  css.setProperty('--mirror-glass',`polygon(${cssPoints(glass,right)})`);
}

const glslPoint = ([x,y]) => `vec2(${x.toFixed(6)},${y.toFixed(6)})`;
export const mirrorGlassClip = glass.map((a,i)=>
  `outside(p,${glslPoint(a)},${glslPoint(glass[(i+1)%glass.length])})`).join(' || ');
