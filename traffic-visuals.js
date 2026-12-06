// Preserve the room protocol's original three traffic classes. Appearance is
// selected by stable traffic ID, so mirrors and every player's view agree.
export const TRAFFIC_MODELS=[
  {name:'coupe',deck:.69,roof:1.22,width:.99,length:2.27,back:-1.58,roofBack:-.76,roofFront:.25,glassFront:1.03,lamps:'sport'},
  {name:'sedan',deck:.80,roof:1.39,width:.95,length:2.37,back:-1.48,roofBack:-.91,roofFront:.25,glassFront:1.03,lamps:'split'},
  {name:'suv',deck:1.03,roof:1.69,width:1.04,length:2.46,back:-2.05,roofBack:-1.62,roofFront:.25,glassFront:1.03,lamps:'bar'},
  {name:'hatchback',deck:.77,roof:1.47,width:.91,length:2.12,back:-1.95,roofBack:-1.57,roofFront:.33,glassFront:1.01,lamps:'upright'},
  {name:'wagon',deck:.83,roof:1.45,width:.96,length:2.45,back:-2.22,roofBack:-1.82,roofFront:.28,glassFront:1.06,lamps:'bar'},
  {name:'pickup',deck:.94,roof:1.73,width:1.04,length:2.50,back:-.82,roofBack:-.52,roofFront:.50,glassFront:1.10,lamps:'upright'},
  {name:'van',deck:.96,roof:1.95,width:1.03,length:2.49,back:-2.36,roofBack:-2.24,roofFront:.66,glassFront:1.37,lamps:'upright'},
];
const variantById=[3,-1,-1,4,-1,5,-1,6,-1,3,4,6,-1,5,-1,-1];

export function trafficModel(car) {
  if(car.isFriend) return 0;
  const variant=variantById[car.i%variantById.length];
  return variant>=0 ? variant : car.kind;
}
