// Cache the same tree and office surfaces for WebGL and compatibility mode.
const cache=new Map();
export const seed=n=>((Math.sin(n*78.233+12.9898)*43758.5453)%1+1)%1;
export function landscape(kind) {
  if(cache.has(kind)) return cache.get(kind);
  const image=document.createElement('canvas');
  image.width=kind.startsWith('ridge')?1024:512;image.height=kind==='palm'?1024:512;
  const c=image.getContext('2d',{willReadFrequently:true});
  let n=kind==='palm'?501:kind==='ridge1'?8301:87;
  const r=()=>seed(n++);
  function stroke(x,y,u,v,w,col){
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v);
    c.strokeStyle=col;c.lineWidth=w;c.stroke();
  }
  if(['ridge0','ridge1','pylon','tower','flats','depot'].includes(kind)) distantSurface(kind,c,r);
  else if(kind==='palm'){
    c.lineCap='round';
    for(let i=0;i<400;i++){
      const f=i/400;
      const x=227+29*f*f;
      stroke(x,1025-2*f*400,x,1021-2*f*400,20-9*f,'#10141a');
      stroke(x+7-3*f,1025-2*f*400,x+6-3*f,1023-2*f*400,3,r()<.55?'#30302c':'#1c2124');
    }
    for(let i=0;i<41;i++){
      const a=(i*2.4),l=(.49+.51*r())*(i<13?.63:1);
      const dx=213*l*Math.cos(a),dy=(i<13?70:-174)+r()*91;
      const sag=65+r()*111, color=['#10191b','#131e1f','#192423','#0b1318','#172122'][i%5];
      let x=256,y=222;
      for(let j=1;j<=58;j++){
        const t=j/58,u=256+dx*t,v=222+dy*t+sag*t*t;
        const width=(.34+r()*.66)*Math.sin(t*3.10);
        stroke(x,y,u,v,5-4*t,color);
        for(const side of [-1,1])
          stroke(u,v,u+dx*.085+side*21*width,v+(26+36*r())*width+dy*.045,1.3+r()*2.1,color);
        x=u;y=v;
      }
    }
  } else if(kind==='canopy'){
    for(let i=0;i<13;i++){
      const x=92+r()*322,y=94+r()*218;
      stroke(256,512,x,y,9,'#14191c');
      for(let j=0;j<68;j++){
        const a=r()*6.28,d=Math.sqrt(r())*81;
        const u=x+d*Math.cos(a),v=y+d*Math.sin(a);
        c.fillStyle=['#11191b','#121b1c','#162020','#172324','#10171b'][j%5];
        for(let k=0;k<36;k++){
          const s=2+r()*11;
          c.fillRect(u+36*r()-18,v+28*r()-14,s,s*.7);
        }
      }
    }
  } else if(kind==='office'){
    const reflect=c.createLinearGradient(0,0,0,512);
    reflect.addColorStop(0,'#354354');reflect.addColorStop(.49,'#253340');reflect.addColorStop(1,'#0e151c');
    c.fillStyle=reflect;c.fillRect(0,0,512,512);
    for(let y=0;y<512;y+=64){
      const occupancy=r()*.49;
      c.fillStyle='#10161e';c.fillRect(0,y,512,15);
      c.fillStyle='#45505a';c.fillRect(0,y+15,512,2);
      for(let x=0;x<512;x+=32){
        const lit=r()<occupancy;
        const glass=c.createLinearGradient(x,y+16,x,y+64);
        if(lit){
          const warm=r()<.73;
          glass.addColorStop(0,warm?'#ffeac2':'#cee5ea');
          glass.addColorStop(.18,warm?'#cca375':'#91a7af');
          glass.addColorStop(1,warm?'#524439':'#354556');
        } else {
          glass.addColorStop(0,'rgba(5,12,26,'+r()*.56+')');glass.addColorStop(1,'#05091566');
        }
        c.fillStyle=glass;c.fillRect(x,y+17,32,47);
        c.fillStyle='#101821';c.fillRect(x,y+16,2,49);c.fillRect(x+16,y+16,1,49);
        if(lit){
          c.fillStyle='#1c1e2488';
          c.fillRect(x+r()*20,y+37,r()*12,27);
          c.fillRect(x+1,y+16,31,Math.floor(r()*13));
          if(r()<.45) for(let j=19;j<64;j+=4)c.fillRect(x,y+j,32,1);
        }
      }
    }
  } else {
    const pixels=c.createImageData(512,512);
    for(let i=0;i<pixels.data.length;i+=4){
      const k=Math.round(110+(r()+r()-1)*91);
      pixels.data.set([k,k,k,255],i);
    }
    c.putImageData(pixels,0,0);
  }
  // Flatten the recorded path commands before reusing these tiles hundreds
  // of times per frame on a software renderer.
  if(kind!=='asphalt') c.putImageData(c.getImageData(0,0,image.width,image.height),0,0);
  cache.set(kind,image);
  return image;
}

// Each texture is rasterized once. There are no new textures as blocks stream in.
function distantSurface(kind,c,r){
  const rect=(color,...coords)=>{c.fillStyle=color;c.fillRect(...coords);};
  const stroke=(color,width,...coords)=>{
    c.beginPath();c.strokeStyle=color;c.lineWidth=width;
    for(let i=0;i<coords.length;i+=2)c.lineTo(coords[i],coords[i+1]);
    c.stroke();
  };
  if(kind.startsWith('ridge')){
    const height=x=>138+52*Math.sin(x*.012)+32*Math.sin(x*.019+3)+10*Math.sin(x*.069)+6*Math.cos(x*.14);
    for(let row=0;row<3;row++){
      const shade=['#303947','#222e39','#1a252f'][row];
      for(let x=0;x<1024;x+=2){
        const y=height(x+row*181)+row*104+(kind==='ridge1'?26*Math.sin(.02*x):0);
        rect(shade,x,y+r()*11,2,512);
        if(r()>.56){
          const h=r()*14;
          rect(shade,x,y-h,3+r()*7,h+17);
        }
      }
      for(let j=0;j<44;j++){
        const u=1000*r(),z=height(u+row*181)+row*104+31+r()*117;
        for(let i=0;i<16;i++){
          if(r()<.28)continue;
          const x=u+i*4,y=z+Math.sin(i*.31)*3+r()*6;
          if(y<height(x+row*181)+row*104+32)continue;
          rect(r()<.67?'#ffa85b20':'#acd2ff22',x-3,y-3,9,8);
          rect(r()<.67?'#fbc492':'#b8cee0',x,y,.8+r()*2.1,1.1+r()*2.4);
        }
      }
    }
    const fade=c.createLinearGradient(0,0,1024,0);
    fade.addColorStop(0,'transparent');fade.addColorStop(.22,'black');
    fade.addColorStop(.78,'black');fade.addColorStop(1,'transparent');
    c.globalCompositeOperation='destination-in';rect(fade,0,0,1024,512);
    c.globalCompositeOperation='source-over';
    return;
  }
  if(kind==='pylon'){
    const ink='#161d25';
    for(let s of [-1,1]){
      const x=y=>256+s*(18+Math.max(0,y-187)*.267);
      stroke(ink,7,x(512),512,x(182),182,256+s*11,6);
      for(let i=0;i<11;i++){
        let y=12+i*45;
        stroke(ink,3,x(y),y,512-x(y+45),y+45);
        stroke(ink,3,x(y),y,512-x(y),y);
      }
      for(let y of [52,129,208]){
        const w=134+y*.32;
        stroke(ink,5,x(y-32),y-32,256+s*w,y,x(y),y);
        stroke(ink,4,256+s*w,y,256+s*w,y+27);
      }
    }
    return;
  }
  const hotel=kind==='flats',depot=kind==='depot';
  const rows=depot?2:hotel?4:15,cols=depot?9:hotel?7:13;
  const h=512/rows,w=512/cols;
  const wall=c.createLinearGradient(0,0,0,512);
  wall.addColorStop(0,hotel?'#574f48':depot?'#555657':'#41556b');
  wall.addColorStop(.69,hotel?'#363437':'#222f3a');wall.addColorStop(1,'#11151a');
  rect(wall,0,0,512,512);
  for(let y=0;y<rows;y++){
    const busy=r();
    for(let x=0;x<cols;x++){
      const u=x*w,v=y*h;
      const lit=r()<(hotel?.43:depot?.16:busy*.41);
      const glass=c.createLinearGradient(0,v,0,v+h);
      const warm=r()<.75;
      glass.addColorStop(0,warm?'#fff8de':'#e1f7ff');
      glass.addColorStop(.28,warm?'#e2aa6a':'#91afcd');
      glass.addColorStop(.95,warm?'#574034':'#43505c');
      if(depot){
        for(let i=0;i<9;i++)rect('#16161d55',u+i*w/9,v,1,h);
        rect('#111923',u+5,v+h*.6,w-10,h*.4);
        if(lit)rect('#ffdfaf',u+12,v+h*.54,w-25,5);
      }else{
        const frame=hotel?10:2;
        rect(lit?glass:'#08111d77',u+frame,v+h*.12,w-2*frame,h*.74);
        rect('#08101aba',u+w*.5,v+h*.12,2,h*.74);
        if(lit)rect('#17172596',u+frame+r()*w*.25,v+h*.55,w*.35,h*.31);
        if(hotel){
          rect('#131820',u,v+h*.73,w,4);
          for(let j=0;j<12;j++)rect('#0d1218',u+j*w/12,v+h*.73,1.5,h*.2);
        }
      }
    }
    rect('#111721',0,(y+1)*h-h*.095,512,h*.095);
  }
  rect('#59606b',0,0,512,5);
  if(depot)rect('#8a6446',0,25,512,18);
}
