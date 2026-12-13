// Roadside set dressing is keyed to route distance. Each side can open into
// a different vista, and approaching a block twice gives the same result.
import { seed } from './landscape.js';
import { ROUTE_SIGNS,FORK_DISTANCE } from './route.js';
import { tunnelAt } from './freeway-tunnels.js';

export const BLOCK=144;
const styles={
  hills:   {trees:13, palms:3, buildings:2, tall:14, far:6, ridge:43},
  campus:  {trees:10, palms:6, buildings:4, tall:28, far:9, ridge:19},
  valley:  {trees:5,  palms:2, buildings:1, tall:9,  far:3, ridge:35},
  urban:   {trees:7,  palms:4, buildings:4, tall:36, far:8, ridge:9},
  freight: {trees:4,  palms:1, buildings:2, tall:10, far:5, ridge:11},
  homes:   {trees:14, palms:5, buildings:5, tall:12, far:7, ridge:21},
};
export function district(index,side){
  const m=index*BLOCK/1000;
  const choices=m<7?['hills','campus','valley','homes','hills']:
    m<14?['campus','freight','hills','campus','valley']:
    m<24?['valley','campus','homes','campus','valley']:
    m<32?['urban','campus','urban','freight','urban']:
    m<54?['homes','campus','homes','valley','freight']:
    m<76?['freight','homes','freight','campus','freight']:
    ['hills','urban','homes','campus','valley'];
  const cell=Math.floor((index+(side>0?2:0))/5);
  const n=Math.floor(seed(cell*271+side*379)*5);
  return choices[n];
}
export function crossing(index) {
  if((index%6+6)%6!==2)return false;
  const at=(index+.5)*BLOCK;
  return Math.abs(FORK_DISTANCE-at)>800 && !tunnelAt(at,120)
    && !ROUTE_SIGNS.some(sign=>Math.abs(sign.at-at)<112);
}
export function buildBlock(index,cash=false) {
  const objects=[];
  for(const side of [-1,1]){
    const key=index*753+side*1811;
    const rand=n=>seed(key+n);
    const style=district(index,side),d=styles[style];
    const pad=side===1&&cash?32:0;
    const put=(kind,x,s,w,h,depth=1,yaw=0,tone=0xffffff)=>{
      objects.push({kind,x:side*(x+pad),s,w,h,depth,yaw,tone});
    };
    // The distant slopes sit behind a second, independently spaced skyline.
    put('ridge'+(rand(9)>.5?1:0),251+rand(13)*39,72,226,d.ridge*(1+rand(41)*.7),1,-side*1.32);
    for(let j=0;j<d.far;j++){
      const k=j*43;
      if(rand(k+14)<.22)continue;
      const h=style==='urban'?22+rand(k+7)*56:6+rand(k+7)*d.tall*1.23;
      const kind=h>26?'tower':rand(k+32)<.53?'flats':'office';
      put(kind,132+rand(k+21)*93,(j+rand(k+12))*BLOCK/d.far,14+rand(k+29)*22,h,
        17+rand(k+27)*19,rand(k+23)*.45-.2,0xa7b3c5);
    }
    const industrial=style==='freight';
    for(let j=0;j<d.buildings;j++){
      const k=817+57*j;
      if(rand(k+42)<.23)continue;
      const height=5+rand(k+31)*d.tall;
      const w=industrial?53:16+rand(k+1)*18;
      const kind=industrial?'depot':height>29?'tower':style==='homes'||height<13?'flats':'office';
      const tone=[0xb6bccc,0xbfc7ce,0x88959d,0xe4d9ca,0xb1bfbd][Math.floor(rand(k+77)*5)];
      put(kind,56+rand(k)*39,(j+.5)*BLOCK/d.buildings,w,height,industrial?50:17+rand(k+3)*10,rand(k+4)*.55-.26,tone);
    }
    if(industrial||style==='valley'||rand(33)<.20)
      put('pylon',industrial?50:102,15+rand(101)*99,17,28+rand(103)*13,1,-side*.45);
    // Cluster vegetation so gaps reveal the middle distance.
    for(let j=0;j<d.trees;j++){
      const k=1891+j*36;
      const ht=3+rand(k+20)*(style==='hills'?9:6);
      put('canopy',21+rand(k+1)*17,(j+rand(k))*BLOCK/d.trees,ht*(.87+rand(k+21)*.65),ht,
        1,-side*.44,rand(k+3)<.5?0xc6caba:0x96adb7);
    }
    for(let j=0;j<d.palms;j++){
      const k=3201+j*19,ht=10+rand(k)*12;
      put('palm',17+rand(k+5)*15,(j+rand(k+1))*BLOCK/d.palms,.49*ht,ht,1,-side*.58);
    }
    for(let j=0;j<8;j++){
      const k=4271+j*17;
      if(rand(k+11)<.32)continue;
      put('canopy',14.7+rand(k+2)*3,(j+rand(k+1))*18,5+rand(k+3)*12,1.4+rand(k+4)*1.6,1,-side*.78,0x818f8b);
    }
  }
  return objects.sort((a,b)=>b.s-a.s);
}
