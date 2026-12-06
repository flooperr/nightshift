import { MAINLINE, I5_BRANCH, MAP_START, MAP_STEP, BRANCH_START, FORK_DISTANCE } from './route-geometry.js';
import { MOUNTAIN_ROUTE, MOUNTAIN_STEP } from './mountain-route.js';

export { FORK_DISTANCE };

export const METERS_PER_MILE = 1609.344;
const START_MILE = 85.10;
const SPLIT_MILE = 93.58;
export const MERGE_DISTANCE = (SPLIT_MILE-START_MILE)*METERS_PER_MILE;
const FREEWAY_LENGTH = MERGE_DISTANCE+72.415*METERS_PER_MILE;

// The freeway is the default track; Mountain mode swaps in the canyon road.
// headingSpan is the half-window used to measure the road's direction.
const TRACKS = {
  freeway:{data:MAINLINE,start:MAP_START,step:MAP_STEP,headingSpan:25,length:FREEWAY_LENGTH},
  mountain:{data:MOUNTAIN_ROUTE.data,start:MOUNTAIN_ROUTE.start,step:MOUNTAIN_STEP,headingSpan:2,length:MOUNTAIN_ROUTE.length},
};
let track = TRACKS.freeway;
export let ROUTE_LENGTH = FREEWAY_LENGTH;
export let activeTrack = 'freeway';
export function setTrack(name) {
  track = TRACKS[name] ?? TRACKS.freeway;
  activeTrack = TRACKS[name] ? name : 'freeway';
  ROUTE_LENGTH = track.length;
}

// Northbound general-purpose exits. Mileposts are interchange references, not individually surveyed sign locations.
const i5 = [
  [85.22,'85B','Avery Parkway'],
  [86.06,'86','Crown Valley Parkway'],
  [87.50,'88','Oso Parkway'],
  [88.81,'89','La Paz Road'],
  [89.75,'90','Alicia Parkway'],
  [90.97,'91','El Toro Road'],
  [91.78,'92A','Lake Forest Drive'],
  [92.45,'92B','Bake Parkway','Truck Bypass'],
  [93.58,'94A','I-405 North','Long Beach'],
];

const i405 = [
  [.719,'1','Irvine Center Drive'],
  [1.574,'2','SR 133 South','Laguna Beach'],
  [2.646,'3','Sand Canyon Avenue','Shady Canyon Drive'],
  [3.717,'4','Jeffrey Road','University Drive'],
  [5.388,'5','Culver Drive'],
  [6.687,'7','Jamboree Road'],
  [7.573,'8','MacArthur Boulevard','John Wayne Airport'],
  [8.510,'9A','SR 55 North / South','Costa Mesa Freeway'],
  [9.278,'9B','Bristol Street','Anton Blvd / Avenue of the Arts'],
  [10.588,'11','South Coast Drive','Fairview Rd / Susan St / Harbor Blvd'],
  [12.240,'12','Euclid Street','Newhope Street'],
  [13.550,'14','Brookhurst Street','Fountain Valley'],
  [14.587,'15A','Warner Avenue West'],
  [14.980,'15B','Magnolia Street'],
  [16.314,'16','Beach Boulevard','SR 39'],
  [17.523,'18','Bolsa Avenue','Goldenwest Street'],
  [18.926,'19','Westminster Boulevard'],
  [20.327,'21','Valley View Street','SR 22 East'],
  [22.413,'22','Seal Beach Boulevard','Los Alamitos Boulevard'],
  [23.050,'23','SR 22 West','7th Street'],
  [23.814,'24','I-605 North'],
  [25.060,'25','Palo Verde Avenue'],
  [25.588,'26A','Woodruff Avenue'],
  [26.132,'26B','Bellflower Boulevard'],
  [27.268,'27','Lakewood Boulevard','Long Beach Airport'],
  [28.827,'29A–B','Cherry Avenue','Spring Street / Signal Hill'],
  [29.366,'29C','Orange Avenue'],
  [29.848,'30A','Atlantic Avenue'],
  [30.112,'30B','Long Beach Boulevard'],
  [31.830,'32A–B','I-710 North / South','Pasadena / Long Beach'],
  [31.868,'32C','Santa Fe Avenue','Hughes Way'],
  [32.552,'33A','Alameda Street','SR 47'],
  [33.328,'33B','Wilmington Avenue'],
  [34.313,'34','Carson Street','Avalon Boulevard South'],
  [34.996,'35','Avalon Boulevard North'],
  [36.368,'36','Main Street'],
  [36.742,'37','I-110 North / South','Los Angeles / San Pedro'],
  [37.598,'38A','Normandie Avenue'],
  [38.192,'38B','Western Avenue'],
  [39.222,'39','Crenshaw Boulevard'],
  [40.345,'40','Artesia Boulevard','To SR 91'],
  [41.362,'42A','Hawthorne Boulevard','SR 107'],
  [42.005,'42B','Inglewood Avenue'],
  [42.977,'43','Rosecrans Avenue','Manhattan Beach'],
  [43.988,'44','El Segundo Boulevard'],
  [44.947,'45A','I-105','El Segundo / Norwalk'],
  [44.952,'45B','Imperial Highway'],
  [45.998,'46','Century Boulevard','LAX Airport'],
  [47.127,'47','Manchester Boulevard','La Cienega Boulevard'],
  [48.045,'48','La Tijera Boulevard'],
  [48.33,'49A','Howard Hughes Parkway','Sepulveda Boulevard'],
  [49.229,'49B','Slauson Avenue','Sepulveda Boulevard'],
  [49.703,'50A–B','SR 90 West / Jefferson Boulevard','Marina del Rey'],
  [50.972,'51','Culver Boulevard','Washington Boulevard'],
  [51.217,'52','Venice Boulevard','Washington Boulevard'],
  [52.935,'53A','National Boulevard'],
  [53.310,'53B','I-10','Santa Monica / Los Angeles'],
  [54.627,'55A','Santa Monica Boulevard','SR 2'],
  [55.314,'55B','Wilshire Boulevard'],
  [56.768,'57A','Sunset Boulevard'],
  [57.062,'57B','Moraga Drive'],
  [58.536,'59','Getty Center Drive','Sepulveda Boulevard'],
  [60.798,'61','Mulholland Drive','Skirball Center Drive'],
  [62.78,'63A','Ventura Boulevard','Sepulveda Blvd / Valley Vista Blvd'],
  [63.20,'63B','US 101','Ventura / Los Angeles'],
  [64.06,'64','Burbank Boulevard'],
  [65.13,'65','Victory Boulevard'],
  [66.14,'66A','Sherman Way East'],
  [66.17,'66B','Sherman Way West','Van Nuys Airport'],
  [67.53,'68','Roscoe Boulevard'],
  [68.51,'69','Nordhoff Street'],
  [70.03,'70','Devonshire Street'],
  [70.62,'71A','SR 118 East / West','Simi Valley'],
  [71.01,'71B','San Fernando Mission Boulevard'],
  [71.53,'72','Rinaldi Street','Mission Hills'],
  [72.415,'','I-5 North','Sacramento'],
];

function junction([mile,number,name,secondary=''], high) {
  let distance=MERGE_DISTANCE+mile*METERS_PER_MILE;
  if(high==='I-5') distance=(mile-START_MILE)*METERS_PER_MILE;
  if(number==='94A' && high==='I-5') distance=FORK_DISTANCE;
  return {number,name,secondary,high,distance};
}

export const ROUTE_EXITS = [...i5.map(exit=>junction(exit,'I-5')),...i405.map(exit=>junction(exit,'I-405'))];

export function currentHighway(distance) {
  if(distance>=ROUTE_LENGTH) return 'I-5 NORTH';
  if(distance>=MERGE_DISTANCE) return 'I-405 NORTH';
  if(distance>=FORK_DISTANCE) return 'I-405 CONNECTOR';
  return 'I-5 NORTH';
}

export function upcomingExits(distance,count=4) {
  const first=ROUTE_EXITS.findIndex(exit=>exit.distance>distance);
  return first<0 ? [] : ROUTE_EXITS.slice(first,first+count);
}

export function remainingDistance(meters) {
  if(meters>=METERS_PER_MILE*.15) return (meters/METERS_PER_MILE).toFixed(2)+' MI';
  return Math.max(0,Math.round(meters/.3048/10)*10)+' FT';
}

export const ROUTE_SIGNS = ROUTE_EXITS.flatMap((exit,index)=>{
  const length = index===0 ? [[116,'380 FT'],[0,'']] :
    index===8 ? [[METERS_PER_MILE,'1 MILE'],[METERS_PER_MILE*.5,'½ MILE'],[0,'']] :
    [[METERS_PER_MILE*.5,'½ MILE'],[0,'']];
  return length.map(([distance,label])=>({...exit,label,at:exit.distance-distance,isSplit:index===8&&!label}));
}).sort((a,b)=>a.at-b.at);

function mapPoint(data, start, meters, step=MAP_STEP) {
  const t = (meters-start)/step;
  const i = Math.max(0,Math.min(data.length/2-2,Math.floor(t)));
  const fraction = t-i;
  const j=i*2;
  return [data[j]+(data[j+2]-data[j])*fraction,data[j+1]+(data[j+3]-data[j+1])*fraction];
}

const trackPoint = meters => mapPoint(track.data,track.start,meters,track.step);

export function routeHeading(meters) {
  const a=trackPoint(meters-track.headingSpan);
  const b=trackPoint(meters+track.headingSpan);
  return Math.atan2(b[0]-a[0],b[1]-a[1]);
}

// Signed curvature (1/m, positive bends right) of the active track.
export function routeCurvature(meters) {
  const turn=routeHeading(meters+2)-routeHeading(meters-2);
  return Math.atan2(Math.sin(turn),Math.cos(turn))/4;
}

export function advanceOnRoute(distance,nextDistance,x,slope) {
  if(nextDistance===distance) return {x,yaw:0};
  const [east,north]=trackPoint(distance);
  const [nextEast,nextNorth]=trackPoint(nextDistance);
  const heading=routeHeading(distance);
  const yaw=routeHeading(nextDistance)-heading;
  const dx=nextEast-east,dz=nextNorth-north;
  const forward=dx*Math.sin(heading)+dz*Math.cos(heading);
  const lateral=dx*Math.cos(heading)-dz*Math.sin(heading);
  // Intersect the player's straight trajectory with the next road cross section.
  const offset=(x+slope*forward-lateral)/(Math.cos(yaw)+slope*Math.sin(yaw));
  return {x:offset,yaw};
}

export function routeFrame(distance) {
  const origin=trackPoint(distance);
  const heading=routeHeading(distance), sin=Math.sin(heading), cos=Math.cos(heading);
  function local(east,north) {
    const x=east-origin[0],y=north-origin[1];
    return {x:x*cos-y*sin,z:-(x*sin+y*cos)};
  }
  return {
    origin, heading, local,
    point(x, ahead) {
      if(ahead===0) return {x,z:0,yaw:0};
      const along=distance+ahead;
      const middle=trackPoint(along);
      const direction=routeHeading(along);
      return {...local(middle[0]+x*Math.cos(direction),middle[1]-x*Math.sin(direction)),yaw:heading-direction};
    },
    branch(ahead) {
      const along=FORK_DISTANCE+ahead;
      const [x,y]=mapPoint(I5_BRANCH,BRANCH_START,along);
      return local(x,y);
    },
  };
}
