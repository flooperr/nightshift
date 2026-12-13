import { currentHighway, remainingDistance, routeFrame, ROUTE_EXITS, ROUTE_LENGTH } from './route.js';
import { REDLINE_RPM, TACH_MAX_RPM } from './transmission.js';
import { distanceInMiles, speedInMph } from './units.js';

// Glass-black screens with the cabin's cyan accent, soft gradients and a
// luxury-coupe layout: twin round gauges and a portrait navigation screen.
const ink='#030508', line='#344c66', muted='#8496a8', white='#f1f6fb', red='#ff4a5e';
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
  const console=display(384,424);
  console.scale(1.2,424/460);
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
      const clusterKey=[speed,drive.gear,tach,distance,drive.automatic,title,toExit,scale.max].join('/');
      const consoleKey=[Math.floor(drive.distance/(mountain?4:12)),title,toExit,mountain?'':lastExitIndex].join('/');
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
  const dish=ctx.createRadialGradient(cx,cy,12,cx,cy,radius+6);
  dish.addColorStop(0,'#080f1a');
  dish.addColorStop(.75,'#0d2f60');
  dish.addColorStop(.94,'#2161a4');
  dish.addColorStop(1,'#040913');
  ctx.fillStyle=dish;
  ctx.beginPath();ctx.arc(cx,cy,radius+6,0,Math.PI*2);ctx.fill();
  const rim=ctx.createLinearGradient(cx,cy-radius,cx,cy+radius);
  rim.addColorStop(0,'#badaef');
  rim.addColorStop(.46,'#4cbfff');
  rim.addColorStop(.83,'#688094');
  rim.addColorStop(1,'#12243a');
  ctx.lineWidth=2.5;ctx.strokeStyle=rim;ctx.stroke();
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
    text(ctx,label,cx+Math.cos(a)*(radius-34),cy+Math.sin(a)*(radius-34)+4,13,
      i/(labels.length-1)>=redFrom?red:'#b9cfde','center',500);
  });
  // Needle tip glow.
  const a=START+SWEEP*Math.min(1,fraction);
  ctx.save();
  ctx.translate(cx,cy);ctx.rotate(a);
  ctx.fillStyle='#ff533c';
  ctx.beginPath();ctx.moveTo(radius-34,-3);ctx.lineTo(radius+4,0);
  ctx.lineTo(radius-34,3);ctx.closePath();ctx.fill();
  ctx.restore();
  const tip=ctx.createRadialGradient(cx+Math.cos(a)*radius,cy+Math.sin(a)*radius,0,
    cx+Math.cos(a)*radius,cy+Math.sin(a)*radius,10);
  tip.addColorStop(0,'#ffffff');
  tip.addColorStop(1,'#ffffff00');
  ctx.fillStyle=tip;
  ctx.beginPath();ctx.arc(cx+Math.cos(a)*radius,cy+Math.sin(a)*radius,10,0,Math.PI*2);ctx.fill();
}

function drawCluster(ctx,accent,speed,gear,rpm,distance,automatic,exit,toExit,scale) {
  const bg=ctx.createLinearGradient(0,0,0,212);
  bg.addColorStop(0,'#0b1729');
  bg.addColorStop(.48,'#0b447d');
  bg.addColorStop(1,ink);
  ctx.fillStyle=bg;
  ctx.fillRect(0,0,512,212);
  const warning=rpm>=REDLINE_RPM-300;
  const shift=warning?red:accent;
  const glow=ctx.createRadialGradient(256,100,10,256,100,106);
  glow.addColorStop(0,shift+'36');
  glow.addColorStop(1,shift+'00');
  ctx.fillStyle=glow;
  ctx.fillRect(150,0,212,210);

  // Keep speed and gear close to the hub axis, clear of the rotating spokes.
  gauge(ctx,111,114,77,speed/scale.max,accent,2,36,scale.labels);
  gauge(ctx,401,114,77,rpm/TACH_MAX_RPM,shift,REDLINE_RPM/TACH_MAX_RPM,40,['0','2','4','6','8','10']);
  text(ctx,'MPH',111,122,18,white,'center',600);
  text(ctx,(rpm/1000).toFixed(1),401,126,36,warning?red:white,'center',800,DISPLAY);
  text(ctx,'×1000',401,145,12,muted,'center');
  text(ctx,String(speed),256,117,78,white,'center',800,DISPLAY,126);
  text(ctx,'M P H',256,136,13,accent,'center',700);
  card(ctx,222,146,68,33,8,shift+'30');
  text(ctx,(automatic?'D':'M')+gear,256,172,30,white,'center',700,DISPLAY);
  // Shift lights spread out from the center, then turn red at the limiter.
  for(let i=0;i<12;i++) {
    const lit=rpm>1200+Math.abs(i-5.5)*1070;
    card(ctx,186+i*12,34,9,5,2,lit?shift:'#33465f');
  }
  text(ctx,distance+' mi',111,190,14,white,'center');
  if(exit) text(ctx,toExit,401,190,14,accent,'center');
  const reflection=ctx.createLinearGradient(80,0,115,212);
  reflection.addColorStop(0,'#bedfff20');
  reflection.addColorStop(.42,'#89b3ec08');
  reflection.addColorStop(.43,'#ffffff00');
  ctx.fillStyle=reflection;
  ctx.fillRect(0,0,512,212);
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
  // A heading-up, scrolling map. Block outlines are decorative, while
  // the route line and exit marker use the track's actual coordinates.
  ctx.save();
  ctx.translate(160,330);
  ctx.rotate(-.26);
  ctx.translate(-160,-330);
  const offset=(distance*.33)%84;
  for(let j=-2;j<7;j++) {
    for(let i=-3;i<=6;i++) {
      const x=i*72,y=j*84+offset;
      ctx.fillStyle=trueMap?'#122e34':'#182c44';
      ctx.fillRect(x+3,y+3,65,77);
      ctx.fillStyle=trueMap?'#193e3b':'#213953';
      ctx.fillRect(x+8,y+9,26,23);
      ctx.fillRect(x+39,y+10,24,47);
      ctx.fillRect(x+7,y+39,23,32);
      ctx.fillRect(x+39,y+63,24,10);
    }
  }
  ctx.strokeStyle='#47627b';
  ctx.lineWidth=2;
  ctx.beginPath();
  for(let i=-3;i<=6;i++){ctx.moveTo(72*i,-140);ctx.lineTo(72*i,600);}
  for(let j=-2;j<7;j++){ctx.moveTo(-200,j*84+offset);ctx.lineTo(520,j*84+offset);}
  ctx.stroke();
  ctx.restore();
  // Render the off-ramp just before passing the upcoming freeway exit.
  if(exit&&!trueMap) {
    const d=exit.distance-distance;
    if(d>=0&&d<800) {
      const x=160+route.point(0,d).x*.9,y=330-d*.33;
      ctx.lineWidth=6;ctx.strokeStyle='#78a3cf';
      ctx.beginPath();ctx.moveTo(x,y+62);ctx.bezierCurveTo(x+14,y+8,x+35,y,x+143,y-15);ctx.stroke();
      card(ctx,x+42,y-19,49,23,5,'#157669');
      text(ctx,exit.number||'EXIT',x+67,y-2,15,white,'center');
    }
  }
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
  ctx.lineWidth=22;
  ctx.strokeStyle='#0b162c';
  ctx.stroke();
  ctx.lineWidth=12;
  ctx.strokeStyle='#207bfc';ctx.stroke();
  ctx.lineWidth=5;
  ctx.strokeStyle=accent;
  ctx.shadowColor=accent;
  ctx.shadowBlur=12;
  ctx.stroke();
  ctx.shadowBlur=0;
  ctx.fillStyle='#1559bb';
  ctx.beginPath();ctx.arc(160,330,23,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#abefff';ctx.lineWidth=1.5;ctx.stroke();
  ctx.fillStyle=white;
  ctx.beginPath();
  ctx.moveTo(160,312);ctx.lineTo(148,342);ctx.lineTo(160,335);ctx.lineTo(172,342);ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Next-exit card.
  card(ctx,12,10,296,108,12,'#10253bf8');
  card(ctx,15,22,4,80,2,accent);
  text(ctx,title,30,42,23,white,'left',700);
  if(exit) {
    text(ctx,exit.label??(exit.number?'EXIT '+exit.number:'NEXT EXIT'),30,69,18,accent,'left',600);
    text(ctx,remainingDistance(exit.distance-distance),290,69,18,white,'right',500);
    ctx.font='700 19px '+FONT;
    wrap(ctx,exit.name,260).forEach((row,i)=>text(ctx,row,30,96+i*22,21,white,'left',700,FONT,260));
  } else {
    text(ctx,'Route complete',30,90,18,white,'left',600);
  }

  // Climate and media tiles along the bottom.
  card(ctx,8,386,304,65,14,'#091422fa');
  for(const x of [20,293]) {
    card(ctx,x,398,5,18,2,'#ff5277');
    card(ctx,x,420,5,18,2,'#4fb7ff');
  }
  for(const x of [113,207]){
    card(ctx,x-2,407,4,16,1,accent);
    card(ctx,x-8,413,16,4,1,accent);
  }
  text(ctx,'21.5°',36,424,20,white,'left',600);
  text(ctx,'AUTO',160,424,13,accent,'center',600);
  text(ctx,'21.5°',280,424,20,white,'right',600);
}
