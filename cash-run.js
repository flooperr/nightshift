import { METERS_PER_MILE, ROUTE_EXITS } from './route.js';

export const COLLISION_LIMIT = 10;
export const CASH_RULES = new Map([
  ['cash',{density:75,payPerMile:1000,manual:false}],
  ['cash-hard',{density:95,payPerMile:2000,manual:true}],
]);
export const FIRST_PAID_MILE = 2;
export const RAMP_HALF_WIDTH = 4.3;
export const RAMP_ENTRY_X = 10.45;

export function runEarnings(meters,rate=CASH_RULES.get('cash').payPerMile) {
  const wholeMiles=Math.floor(meters/METERS_PER_MILE);
  return Math.max(0,wholeMiles-FIRST_PAID_MILE+1)*rate;
}

// Close interchanges use one signed cash-out lane so their entrances never overlap.
const exits=[];
for(const exit of ROUTE_EXITS) {
  const last=exits.at(-1);
  if(last && exit.distance-last.at<355) {
    last.numbers.push(exit.number);
    continue;
  }
  exits.push({at:exit.distance,numbers:exit.number?[exit.number]:[],name:exit.name});
}
export const CASH_RAMPS=exits.map(exit=>({
  label:exit.numbers.length?'Exit '+exit.numbers.join(' / '):exit.name,
  start:exit.at-125,
  entryEnd:exit.at+23,
  finish:exit.at+210,
}));

export function cashRampsNear(distance) {
  return CASH_RAMPS.filter(ramp=>ramp.finish>distance-140 && ramp.start<distance+650);
}

export function rampEntrance(ramps,distance) {
  return ramps.find(ramp=>distance>=ramp.start && distance<ramp.entryEnd);
}

export function rampCenter(ramp,distance) {
  const t=Math.max(0,Math.min(1,(distance-ramp.start-88)/(ramp.finish-ramp.start-105)));
  return 9.5+29*t*t*(3-2*t);
}

export function rampSign(ramp,finish=false) {
  return finish
    ? {cash:true,name:'CASH OUT',secondary:ramp.label,label:'PAYOUT LINE'}
    : {cash:true,name:'CASH OUT',secondary:ramp.label,label:'KEEP RIGHT  ↗'};
}


// Keep the fixture over the highway and move its support around the off-ramp.
export function freewayPoleX(side,ramps,distance) {
  const pole=side*11.6;
  if(side<0) return pole;
  const ramp=ramps.find(ramp=>distance>=ramp.start && distance<=ramp.finish+10);
  if(!ramp) return pole;
  const center=rampCenter(ramp,distance);
  return Math.abs(center-pole)<RAMP_HALF_WIDTH+.5 ? center+RAMP_HALF_WIDTH+.6 : pole;
}
