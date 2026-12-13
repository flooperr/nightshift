// Preserve the room protocol's original three traffic classes. Appearance is
// selected by stable traffic ID, so mirrors and every player's view agree.
export const TRAFFIC_MODELS=[
  {name:'coupe',deck:.69,roof:1.22,width:.99,length:2.27,back:-1.58,roofBack:-.76,roofFront:.25,glassFront:1.03,lamps:'sport'},
  {name:'sedan',deck:.80,roof:1.39,width:.95,length:2.37,back:-1.48,roofBack:-.91,roofFront:.25,glassFront:1.03,lamps:'split'},
  {name:'suv',deck:1.03,roof:1.69,width:1.04,length:2.46,back:-2.05,roofBack:-1.62,roofFront:.25,glassFront:1.03,lamps:'bar'},
  {name:'hatchback',deck:.77,roof:1.47,width:.91,length:2.12,back:-1.95,roofBack:-1.57,roofFront:.33,glassFront:1.01,lamps:'split'},
  {name:'wagon',deck:.83,roof:1.45,width:.96,length:2.45,back:-2.22,roofBack:-1.82,roofFront:.28,glassFront:1.06,lamps:'split'},
  {name:'pickup',deck:.94,roof:1.73,width:1.04,length:2.50,back:-.82,roofBack:-.52,roofFront:.50,glassFront:1.10,lamps:'upright'},
  {name:'van',deck:.96,roof:1.95,width:1.03,length:2.49,back:-2.36,roofBack:-2.24,roofFront:.66,glassFront:1.37,lamps:'upright'},
  {name:'stingray',deck:.805,roof:1.24,width:1.005,length:2.305,back:-1.775,roofBack:-.625,roofFront:.298,glassFront:1.126,lamps:'quad'},
];
export const SPORT_INDEX=TRAFFIC_MODELS.findIndex(m=>m.name==='stingray');
const variantById=[3,-1,-1,4,-1,5,-1,6,-1,3,4,6,-1,5,-1,-1];

export function trafficModel(car) {
  if(car.isFriend) return 0;
  // Change the selection only when a traffic slot is recycled offscreen.
  // The server already sends the same generation to all players.
  if((car.i+13*((car.generation??1)-1))%43===12) return SPORT_INDEX;
  const variant=variantById[car.i%variantById.length];
  return variant>=0 ? variant : car.kind;
}

// Match the viewpoints baked by art/render_traffic.py. The atlas is only
// used by Canvas. Physics and multiplayer both use the same vehicle pose.
export const TRAFFIC_ANGLES=[0,10,20,32,46,62,78,90,115,140,160,180];
export function trafficView(angle) {
  let i=0;
  while(i<TRAFFIC_ANGLES.length-1 && angle>(TRAFFIC_ANGLES[i]+TRAFFIC_ANGLES[i+1])/2) i++;
  return i;
}

// Axle locations and tire radii from the body generators in art/, in metres.
// Only the alloy vertices around an axle turn. Window trim, badges, brakes
// and exhaust tips use the same material and stay fixed to the car.
const axles={
  coupe:[1.4,.34],sedan:[1.44,.34],suv:[1.48,.38],hatchback:[1.33,.32],
  wagon:[1.5,.34],pickup:[1.54,.40],van:[1.52,.35],
};
export function rimCenter(model,x,y,z){
  if(Math.abs(x)<.72)return null;
  const rear=z>0;
  const [offset,r]=model==='stingray'?(rear?[1.37,.356]:[1.35,.337]):axles[model];
  const center=rear?offset:-offset;
  return (y-r)**2+(z-center)**2<(.82*r)**2?[r,center]:null;
}

export function rollingAlloy(shader) {
  shader.vertexShader=`
    attribute vec2 axle;
    attribute float travelMeters;
  `+shader.vertexShader.replace('#include <beginnormal_vertex>',`
    #include <beginnormal_vertex>
    float phase= -travelMeters / max(.1,axle.x);
    float sn=sin(phase),cs=cos(phase);
    mat2 roll=mat2(cs,sn,-sn,cs);
    if(axle.x>.0) objectNormal.yz=roll*objectNormal.yz;
  `).replace('#include <begin_vertex>',`
    #include <begin_vertex>
    if(axle.x>.0) transformed.yz=axle+roll*(transformed.yz-axle);
  `);
}
