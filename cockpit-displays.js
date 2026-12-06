import { currentHighway, remainingDistance, routeFrame, ROUTE_EXITS, ROUTE_LENGTH } from './route.js';
import { REDLINE_RPM, TACH_MAX_RPM } from './transmission.js';
import { distanceInMiles, speedInMph } from './units.js';

// Glass-black screens with the cabin's cyan accent, soft gradients and a
// luxury-coupe layout: twin round gauges and a portrait navigation screen.
const ink='#030508', panel='#0b1119', line='#1d2a38', muted='#8496a8', white='#f1f6fb', red='#ff4a5e';
const FONT='Space, system-ui, sans-serif', DISPLAY='Barlow, system-ui, sans-serif';
const START=Math.PI*.75, SWEEP=Math.PI*1.5;
// Speedometer scales: the normal 150 mph car, and the 210 mph unlocked cap.
const SPEED_SCALES=[{max:160,labels:['0','40','80','120','160']},{max:240,labels:['0','60','120','180','240']}];

function display(width,height) {
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  return canvas.getContext('2d');
}

function text(ctx,value,x,y,size,color=white,align='left',weight=600,font=FONT,maxWidth) {
  ctx.font=weight+' '+size+'px '+font;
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

export function createCockpitDisplays(accent='#77dfff') {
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
      while(lastExitIndex>0 && ROUTE_EXITS[lastExitIndex-1].distance>drive.distance) lastExitIndex--;
      while(lastExitIndex<ROUTE_EXITS.length && ROUTE_EXITS[lastExitIndex].distance<=drive.distance) lastExitIndex++;
      const mountain=drive.runMode==='mountain';
      const next=mountain ? {label:'FINISH',name:'Canyon summit',distance:ROUTE_LENGTH} : ROUTE_EXITS[lastExitIndex];
      const title=mountain ? 'CANYON ROAD' : currentHighway(drive.distance);
      const toExit=next ? remainingDistance(next.distance-drive.distance) : '';
      const scale=SPEED_SCALES[speedInMph(drive.topSpeed??0)>160?1:0];
      const clusterKey=[speed,drive.gear,tach,distance,drive.automatic,toExit,scale.max].join('/');
      const consoleKey=[Math.floor(drive.distance/(mountain?4:12)),title,mountain?'':lastExitIndex].join('/');
      const clusterChanged=clusterKey!==previousCluster;
      const consoleChanged=consoleKey!==previousConsole;
      if(clusterChanged) {
        drawCluster(cluster,accent,speed,drive.gear,tach,distance,drive.automatic,next,toExit,scale);
        previousCluster=clusterKey;
      }
      if(consoleChanged) {
        drawConsole(console,accent,drive.distance,next,title,mountain);
        previousConsole=consoleKey;
      }
      return {clusterChanged,consoleChanged};
    },
  };
}

function gauge(ctx,cx,cy,radius,fraction,color,redFrom,ticks,labels) {
  ctx.lineCap='round';
  ctx.lineWidth=7;
  ctx.strokeStyle=line;
  ctx.beginPath();ctx.arc(cx,cy,radius,START,START+SWEEP);ctx.stroke();
  if(redFrom<1) {
    ctx.strokeStyle='#4a1720';
    ctx.beginPath();ctx.arc(cx,cy,radius,START+SWEEP*redFrom,START+SWEEP);ctx.stroke();
  }
  const sweep=ctx.createLinearGradient(cx-radius,cy,cx+radius,cy);
  sweep.addColorStop(0,color+'55');
  sweep.addColorStop(1,color);
  ctx.strokeStyle=fraction>=redFrom ? red : sweep;
  ctx.beginPath();ctx.arc(cx,cy,radius,START,START+SWEEP*Math.max(.001,Math.min(1,fraction)));ctx.stroke();
  ctx.lineCap='butt';
  for(let i=0;i<=ticks;i++) {
    const a=START+SWEEP*i/ticks;
    const major=i%(ticks/(labels.length-1))===0;
    ctx.strokeStyle=i/ticks>=redFrom ? red : major ? '#9fb3c6' : '#3a4b5c';
    ctx.lineWidth=major?2:1;
    ctx.beginPath();
    ctx.moveTo(cx+Math.cos(a)*(radius-12),cy+Math.sin(a)*(radius-12));
    ctx.lineTo(cx+Math.cos(a)*(radius-(major?22:17)),cy+Math.sin(a)*(radius-(major?22:17)));
    ctx.stroke();
  }
  labels.forEach((label,i)=>{
    const a=START+SWEEP*i/(labels.length-1);
    text(ctx,label,cx+Math.cos(a)*(radius-34),cy+Math.sin(a)*(radius-34)+4,11,
      i/(labels.length-1)>=redFrom?red:muted,'center',500);
  });
  // Needle tip glow.
  const a=START+SWEEP*Math.min(1,fraction);
  const tip=ctx.createRadialGradient(cx+Math.cos(a)*radius,cy+Math.sin(a)*radius,0,
    cx+Math.cos(a)*radius,cy+Math.sin(a)*radius,10);
  tip.addColorStop(0,'#ffffff');
  tip.addColorStop(1,'#ffffff00');
  ctx.fillStyle=tip;
  ctx.beginPath();ctx.arc(cx+Math.cos(a)*radius,cy+Math.sin(a)*radius,10,0,Math.PI*2);ctx.fill();
}

function drawCluster(ctx,accent,speed,gear,rpm,distance,automatic,exit,toExit,scale) {
  const bg=ctx.createLinearGradient(0,0,0,212);
  bg.addColorStop(0,'#07101a');
  bg.addColorStop(1,ink);
  ctx.fillStyle=bg;
  ctx.fillRect(0,0,512,212);

  // Speedometer left, tachometer right.
  gauge(ctx,104,112,84,speed/scale.max,accent,2,36,scale.labels);
  text(ctx,String(speed),104,122,40,white,'center',800,DISPLAY);
  text(ctx,'MPH',104,142,11,muted,'center',500);
  gauge(ctx,408,112,84,rpm/TACH_MAX_RPM,accent,REDLINE_RPM/TACH_MAX_RPM,40,['0','2','4','6','8','10']);
  text(ctx,(rpm/1000).toFixed(1),408,122,34,rpm>=REDLINE_RPM-200?red:white,'center',800,DISPLAY);
  text(ctx,'×1000 RPM',408,142,11,muted,'center',500);

  // Center: gear, shift mode and the next exit, kept above the airbag cover.
  card(ctx,208,22,96,70,12,panel);
  text(ctx,String(gear),256,78,58,white,'center',800,DISPLAY);
  text(ctx,automatic?'D  AUTO':'M  MANUAL',256,110,12,accent,'center',600);
  if(exit) {
    text(ctx,exit.label??(exit.number?'EXIT '+exit.number:'NEXT EXIT'),256,136,11,muted,'center',500);
    text(ctx,toExit,256,154,15,white,'center',700);
  }
  text(ctx,distance+' mi',256,200,11,muted,'center',500);
}

function wrap(ctx,value,maxWidth) {
  const lines=[''];
  for(const word of value.split(' ')) {
    const tryLine=lines.at(-1) ? lines.at(-1)+' '+word : word;
    if(ctx.measureText(tryLine).width>maxWidth && lines.at(-1)) lines.push(word);
    else lines[lines.length-1]=tryLine;
  }
  return lines.slice(0,2);
}

function drawConsole(ctx,accent,distance,exit,title=currentHighway(distance),trueMap=false) {
  ctx.fillStyle=ink;
  ctx.fillRect(0,0,320,460);

  // Map fills the screen; cards float over it.
  const route=routeFrame(distance);
  ctx.save();
  const water=ctx.createLinearGradient(0,0,0,460);
  water.addColorStop(0,'#0a1420');
  water.addColorStop(1,'#060b12');
  ctx.fillStyle=water;
  ctx.fillRect(0,0,320,460);
  ctx.strokeStyle='#111d2a';
  ctx.lineWidth=1;
  ctx.beginPath();
  for(let x=-20;x<340;x+=26){ctx.moveTo(x,0);ctx.lineTo(x+40,460);}
  for(let y=10;y<460;y+=30){ctx.moveTo(0,y);ctx.lineTo(320,y-12);}
  ctx.stroke();
  ctx.beginPath();
  for(let d=-120;d<=900;d+=20) {
    // Tight mountain roads use a true-shape map; the freeway map is stretched.
    const point=route.point(0,d*(trueMap?.45:1));
    const x=160+point.x*(trueMap?.75:.9);
    const y=trueMap ? 330+point.z*.75 : 330-d*.33;
    if(d===-120) ctx.moveTo(x,y);
    else ctx.lineTo(x,y);
  }
  ctx.lineJoin='round';
  ctx.lineWidth=18;
  ctx.strokeStyle='#1c2b3b';
  ctx.stroke();
  ctx.lineWidth=7;
  ctx.strokeStyle=accent;
  ctx.shadowColor=accent;
  ctx.shadowBlur=12;
  ctx.stroke();
  ctx.shadowBlur=0;
  ctx.fillStyle=white;
  ctx.beginPath();
  ctx.moveTo(160,312);ctx.lineTo(148,342);ctx.lineTo(160,335);ctx.lineTo(172,342);ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Next-exit card.
  card(ctx,14,14,292,112,16,'#0d1620ee');
  text(ctx,title,30,44,18,white,'left',700);
  if(exit) {
    text(ctx,exit.label??(exit.number?'EXIT '+exit.number:'NEXT EXIT'),30,70,13,accent,'left',600);
    text(ctx,remainingDistance(exit.distance-distance),290,70,13,muted,'right',500);
    ctx.font='700 19px '+FONT;
    wrap(ctx,exit.name,260).forEach((row,i)=>text(ctx,row,30,96+i*22,19,white,'left',700,FONT,260));
  } else {
    text(ctx,'Route complete',30,90,18,white,'left',600);
  }

  // Climate and media tiles along the bottom.
  card(ctx,14,388,292,58,14,'#0d1620ee');
  text(ctx,'21.5°',36,424,20,white,'left',600);
  text(ctx,'AUTO',160,424,13,accent,'center',600);
  text(ctx,'21.5°',284,424,20,white,'right',600);
}
