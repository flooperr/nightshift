// A fictional two-lane canyon road for Mountain mode. The layout is a list of
// straights and constant-radius corners (positive angles turn right). Curvature
// is eased over a short distance so corners tighten progressively, like the
// spiral transitions on real roads.

export const MOUNTAIN_STEP = 2;
export const MOUNTAIN_LEAD_IN = 240;
const RUN_OUT = 600;
const EASE_LENGTH = 26;

// [length] is a straight; [radius, degrees] is a corner.
export const MOUNTAIN_LAYOUT = [
  [260],
  [180,32],[70],[140,-40],[90],
  [60,78],[40],[48,-96],[110],
  [32,-168],[90],[34,166],[150],
  [110,-48],[60],[85,62],[50],[120,-30],[180],
  [40,120],[60],[55,-70],[80],[200,25],[120],
  [30,-172],[70],[30,170],[90],[32,-160],[160],
  [150,40],[40],[75,-85],[30],[90,60],[140],
  [45,-110],[50],[60,95],[70],[160,-28],[200],
  [36,172],[80],[34,-176],[130],
  [120,-55],[50],[65,90],[60],[50,-80],[150],
  [250,-20],[160],[28,-170],[60],[28,172],[260],
];

function curvatureProfile(corners) {
  const raw=[];
  const push=(length,curvature)=>{
    for(let i=0;i<Math.round(length);i++) raw.push(curvature);
  };
  push(MOUNTAIN_LEAD_IN,0);
  for(const [a,b] of MOUNTAIN_LAYOUT) {
    if(b===undefined) push(a,0);
    else {
      const length=Math.abs(b)*Math.PI/180*a;
      corners.push({start:raw.length-MOUNTAIN_LEAD_IN,end:raw.length-MOUNTAIN_LEAD_IN+length,radius:a,direction:Math.sign(b)});
      push(length,Math.sign(b)/a);
    }
  }
  push(RUN_OUT,0);
  // Two box filters give a smooth ramp in and out of each corner while keeping
  // the total turn of every corner unchanged.
  let smooth=raw;
  for(let pass=0;pass<2;pass++) {
    const half=EASE_LENGTH/4|0, next=new Float64Array(smooth.length);
    let sum=0;
    for(let i=-half;i<=half;i++) sum+=smooth[Math.max(0,Math.min(smooth.length-1,i))];
    for(let i=0;i<smooth.length;i++) {
      next[i]=sum/(half*2+1);
      sum+=smooth[Math.min(smooth.length-1,i+half+1)]-smooth[Math.max(0,i-half)];
    }
    smooth=next;
  }
  return smooth;
}

function build() {
  const corners=[];
  const curvature=curvatureProfile(corners);
  const points=[0,0];
  let east=0,north=0,heading=0;
  for(let i=0;i<curvature.length;i++) {
    heading+=curvature[i]*.5;
    east+=Math.sin(heading);
    north+=Math.cos(heading);
    heading+=curvature[i]*.5;
    if((i+1)%MOUNTAIN_STEP===0) points.push(east,north);
  }
  return {
    data:Float64Array.from(points),
    start:-MOUNTAIN_LEAD_IN,
    length:curvature.length-MOUNTAIN_LEAD_IN-RUN_OUT,
    // Each corner's span in route meters, radius, and direction (1 = right).
    corners,
  };
}

export const MOUNTAIN_ROUTE = build();
