// Exposure through the side glass peaks just before the streetlight
// reaches the roof. Position drives the effect, independently of FPS.
export function cabinExposure(distance,laneX,tunnelWeight=0,mountain=false) {
  if(mountain)return {light:0,sweep:0,side:0};
  const away=((distance+30)%48+48)%48-24;
  const side=Math.max(-1,Math.min(1,laneX/8.8));
  const span=10-2.4*Math.abs(side);
  const street=Math.exp(-Math.pow(away/span,2))*(.61+.33*side*side);
  const tunnel=.49+.065*Math.cos((distance-6)*Math.PI/6);
  return {light:street+(tunnel-street)*tunnelWeight,
    sweep:Math.tanh(away/8)*(1-tunnelWeight),side};
}

// A rough surface breaks up long reflections into short horizontal glints.
// Build once for both the perspective canvas and the instanced road quads.
export function reflectedLight(r=255,g=255,b=255) {
  const tile=document.createElement('canvas');
  tile.width=96; tile.height=256;
  const ctx=tile.getContext('2d');
  const image=ctx.createImageData(96,256);
  let state=89722;
  const random=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
  for(let y=0;y<256;y++) {
    const v=(y-127.5)/128;
    const row=Math.exp(-5*v*v)*(.39+.61*random());
    const shift=.09*(random()-.5);
    for(let x=0;x<96;x++) {
      const u=(x-47.5)/48+shift;
      const shape=.44*Math.exp(-5*u*u)+.56*Math.exp(-49*u*u);
      const i=(y*96+x)*4;
      image.data[i]=r;image.data[i+1]=g;image.data[i+2]=b;
      image.data[i+3]=255*shape*row*(.56+.44*random());
    }
  }
  ctx.putImageData(image,0,0);
  return tile;
}

// Soft rectangular occlusion from the floor pan. Darkest under the chassis,
// with four denser tire contact regions and a gradual edge falloff.
export function underbodyShadow(){
  const tile=document.createElement('canvas');
  tile.width=128;tile.height=256;
  const ctx=tile.getContext('2d');
  const pixels=ctx.createImageData(128,256);
  for(let row=0;row<256;row++)for(let col=0;col<128;col++){
    const x=Math.abs(col-63.5)/64,z=Math.abs(row-127.5)/128;
    const body=Math.exp(-Math.pow(x/.65,4)-Math.pow(z/.67,6));
    const tire=Math.exp(-(((x-.535)/.095)**2+((z-.414)/.102)**2));
    const i=4*(row*128+col);
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=255;
    pixels.data[i+3]=Math.min(255,222*body+124*tire+24*Math.exp(-3*(x*x+z*z)));
  }
  ctx.putImageData(pixels,0,0);
  return tile;
}
