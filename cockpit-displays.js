import { currentHighway, remainingDistance, routeFrame, ROUTE_EXITS } from './route.js';
import { REDLINE_RPM } from './transmission.js';
import { speedInMph } from './units.js';

function display(width,height) {
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  return canvas.getContext('2d');
}

export function createCockpitDisplays(accent) {
  const cluster=display(512,212);
  const console=display(320,460);
  let previousCluster,previousConsole;
  return {
    driverCanvas:cluster.canvas,consoleCanvas:console.canvas,
    update(drive,rpm=850) {
      const speed=speedInMph(drive.speed);
      const tach=Math.round(rpm/50);
      const clusterKey=[speed,drive.gear,tach].join('/');
      const routeStep=Math.floor(drive.distance/16);
      const next=ROUTE_EXITS.find(exit=>exit.distance>drive.distance);
      const consoleKey=[routeStep,currentHighway(drive.distance),next?.number].join('/');
      const clusterChanged=clusterKey!==previousCluster;
      const consoleChanged=consoleKey!==previousConsole;
      if(clusterChanged) {
        drawCluster(cluster,accent,speed,drive.gear,tach*50);
        previousCluster=clusterKey;
      }
      if(consoleChanged) {
        drawConsole(console,accent,drive.distance,next);
        previousConsole=consoleKey;
      }
      return {clusterChanged,consoleChanged};
    },
  };
}

function drawCluster(ctx,accent,speed,gear,rpm) {
  ctx.fillStyle='#080f1a';ctx.fillRect(0,0,512,212);
  const background=ctx.createLinearGradient(0,0,0,212);
  background.addColorStop(0,'#15273a');background.addColorStop(.6,'#0a111d');
  ctx.fillStyle=background;ctx.fillRect(8,8,496,196);
  ctx.textAlign='center';
  ctx.fillStyle='#8fa9bc';ctx.font='600 17px sans-serif';
  ctx.fillText('NIGHTSHIFT',256,30);
  ctx.fillText('MPH',106,154);
  ctx.fillText('GEAR',409,154);
  ctx.fillStyle='#f0f7fb';ctx.font='bold 76px sans-serif';
  ctx.fillText(String(speed),106,123);
  ctx.font='bold 55px sans-serif';ctx.fillText(String(gear),409,123);
  ctx.strokeStyle='#253d54';ctx.lineWidth=9;
  const start=.8*Math.PI,end=2.2*Math.PI;
  ctx.beginPath();ctx.arc(256,119,55,start,end);ctx.stroke();
  ctx.strokeStyle=rpm>=REDLINE_RPM?'#ff607f':accent;
  ctx.beginPath();ctx.arc(256,119,55,start,start+(end-start)*Math.min(1,rpm/REDLINE_RPM));ctx.stroke();
  ctx.fillStyle='#d2e5ef';ctx.font='600 24px sans-serif';ctx.fillText(rpm,256,121);
  ctx.font='14px sans-serif';ctx.fillText('RPM',256,143);
  ctx.fillStyle=accent;ctx.fillRect(42,181,428,2);
}

function drawConsole(ctx,accent,distance,exit) {
  ctx.fillStyle='#08111d';ctx.fillRect(0,0,320,460);
  ctx.fillStyle='#122033';ctx.fillRect(0,0,320,64);
  ctx.fillStyle='#e2f0f8';ctx.font='600 22px sans-serif';ctx.fillText(currentHighway(distance),20,39);
  if(exit) {
    ctx.fillStyle='#15263b';ctx.fillRect(16,73,288,78);
    ctx.font='600 17px sans-serif';ctx.fillStyle=accent;
    const number=exit.number?'EXIT '+exit.number:'';
    ctx.fillText(number,30,102);
    ctx.textAlign='right';ctx.fillText(remainingDistance(exit.distance-distance),290,102);
    ctx.textAlign='left';ctx.fillStyle='#edf8ff';ctx.font='600 20px sans-serif';
    ctx.fillText(exit.name,30,132,257);
  }
  const route=routeFrame(distance);
  const path=[];
  for(let d=-35;d<=380;d+=20) {
    path.push([Math.max(28,Math.min(292,160+route.point(0,d).x*.58)),307-d*.35]);
  }
  ctx.beginPath();path.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
  ctx.strokeStyle='#245070';ctx.lineWidth=15;ctx.lineJoin='round';ctx.stroke();
  ctx.strokeStyle=accent;ctx.lineWidth=5;ctx.stroke();
  ctx.fillStyle='#f1f8ff';ctx.beginPath();
  ctx.moveTo(160,295);ctx.lineTo(152,316);ctx.lineTo(160,312);ctx.lineTo(168,316);ctx.closePath();ctx.fill();
}
