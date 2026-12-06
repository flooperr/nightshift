import { currentHighway, remainingDistance, routeFrame, ROUTE_EXITS } from './route.js';
import { REDLINE_RPM } from './transmission.js';
import { distanceInMiles, speedInMph } from './units.js';

const ink='#080e17', surface='#101c2a', line='#2b4054', muted='#a0b6c7', white='#ecf5ff', red='#ff657a';

function display(width,height) {
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  return canvas.getContext('2d');
}

function text(ctx,value,x,y,size,color=white,align='left',weight=600,maxWidth) {
  ctx.font=weight+' '+size+'px system-ui, sans-serif';
  ctx.textAlign=align;
  ctx.fillStyle=color;
  ctx.fillText(value,x,y,maxWidth);
}

function card(ctx,x,y,w,h,r,color) {
  ctx.beginPath();
  ctx.roundRect(x,y,w,h,r);
  ctx.fillStyle=color;
  ctx.fill();
}

export function createCockpitDisplays(accent) {
  const cluster=display(512,212);
  const console=display(320,460);
  let previousCluster,previousConsole;
  let lastExitIndex=0;
  return {
    driverCanvas:cluster.canvas,consoleCanvas:console.canvas,
    update(drive,rpm=850) {
      const speed=speedInMph(drive.speed);
      const tach=Math.round(rpm/100)*100;
      const distance=distanceInMiles(drive.distance);
      const clusterKey=[speed,drive.gear,tach,distance,drive.automatic].join('/');
      while(lastExitIndex>0 && ROUTE_EXITS[lastExitIndex-1].distance>drive.distance) lastExitIndex--;
      while(lastExitIndex<ROUTE_EXITS.length && ROUTE_EXITS[lastExitIndex].distance<=drive.distance) lastExitIndex++;
      const next=ROUTE_EXITS[lastExitIndex];
      const consoleKey=[Math.floor(drive.distance/12),currentHighway(drive.distance),lastExitIndex].join('/');
      const clusterChanged=clusterKey!==previousCluster;
      const consoleChanged=consoleKey!==previousConsole;
      if(clusterChanged) {
        drawCluster(cluster,accent,speed,drive.gear,tach,distance,drive.automatic);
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

function drawCluster(ctx,accent,speed,gear,rpm,distance,automatic) {
  ctx.fillStyle=ink;
  ctx.fillRect(0,0,512,212);
  card(ctx,6,6,500,200,15,'#111d2b');
  card(ctx,10,10,492,192,12,ink);
  const width=280, left=116;
  ctx.fillStyle=surface;
  ctx.fillRect(left,32,width,10);
  const max=8000;
  const hot=REDLINE_RPM/max*width;
  ctx.fillStyle='#542537';
  ctx.fillRect(left+hot,32,width-hot,10);
  ctx.fillStyle=rpm>=REDLINE_RPM ? red : accent;
  ctx.fillRect(left,32,Math.min(width,width*rpm/max),10);
  for(let tick=0;tick<=8;tick++) {
    const x=left+tick*width/8;
    ctx.fillStyle=tick===8 ? red : line;
    ctx.fillRect(x-1,31,2,15);
    text(ctx,String(tick),x,63,13,tick===8?red:muted,'center');
  }

  text(ctx,distance,58,115,24);
  text(ctx,'TRIP MI',58,138,12,muted);
  text(ctx,String(speed),248,116,64,white,'center',750);
  text(ctx,'MPH',323,114,13,muted,'center');
  card(ctx,375,72,105,80,9,surface);
  text(ctx,String(gear),427,121,45,white,'center',700);
  text(ctx,automatic?'AUTO':'MANUAL',427,140,12,accent,'center');
  ctx.fillStyle=line;
  ctx.fillRect(32,187,width,1);
}

function drawConsole(ctx,accent,distance,exit) {
  ctx.fillStyle=ink;
  ctx.fillRect(0,0,320,460);
  card(ctx,12,12,296,436,15,'#101c2a');
  text(ctx,currentHighway(distance),28,49,22,white,'left',750);
  if(exit) {
    text(ctx,exit.number?'EXIT '+exit.number:'NEXT EXIT',28,81,15,accent);
    text(ctx,remainingDistance(exit.distance-distance),292,81,15,muted,'right');
    text(ctx,exit.name,28,111,22,white,'left',700,264);
  } else {
    text(ctx,'Route complete',28,93,20);
  }
  card(ctx,25,130,270,302,11,'#0b1521');

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(25,130,270,302,11);
  ctx.clip();
  ctx.strokeStyle='#1b2b3d';
  ctx.lineWidth=1;
  ctx.beginPath();
  for(let x=40;x<300;x+=21){ctx.moveTo(x,130);ctx.lineTo(x,432);}
  for(let y=141;y<432;y+=21){ctx.moveTo(25,y);ctx.lineTo(295,y);}
  ctx.stroke();
  const route=routeFrame(distance);
  ctx.beginPath();
  for(let d=-95;d<=650;d+=20) {
    const x=160+route.point(0,d).x*.92;
    const y=334-d*.38;
    if(d===-95) ctx.moveTo(x,y);
    else ctx.lineTo(x,y);
  }
  ctx.lineJoin='round';
  ctx.lineWidth=16;
  ctx.strokeStyle='#27425d';
  ctx.stroke();
  ctx.lineWidth=5;
  ctx.strokeStyle=accent;
  ctx.stroke();
  ctx.fillStyle=white;
  ctx.beginPath();
  ctx.moveTo(160,318);ctx.lineTo(150,342);ctx.lineTo(160,338);ctx.lineTo(170,342);ctx.closePath();
  ctx.fill();
  ctx.restore();
}
