import { Drive, clamp, ease, MAX_SPEED, UNLOCKED_SPEED } from './driving.js';
import { World } from './world.js';
import { CompatibilityWorld } from './compatibility.js';
import { RearMirror } from './rear-mirror.js';
import { styleMirror } from './mirror-shape.js';
import { EngineAudio } from './audio.js';
import { engineRpm, GEAR_SPEED_LIMITS, REDLINE_RPM, TACH_MAX_RPM } from './transmission.js';
import { distanceInMiles, speedInMph } from './units.js';
import { CASH_RAMPS, COLLISION_LIMIT } from './cash-run.js';
import { currentHighway, upcomingExits, remainingDistance, routeHeading, setTrack } from './route.js';
import { cockpitAim, followCockpitYaw } from './cockpit-camera.js';
import { OnlineDrive } from './online.js';
import { connectSettings } from './settings.js';

const $=id=>document.getElementById(id);
const prefs={
  get(key,fallback){try{return localStorage.getItem('nightshift:'+key)??fallback;}catch{return fallback;}},
  set(key,value){try{localStorage.setItem('nightshift:'+key,value);}catch{}}
};
const formatted=n=>Math.round(n).toString().padStart(6,'0');
const drive=new Drive();
const preview=new Drive(()=>.37);
const audio=new EngineAudio(prefs.get('sound','on')==='on');
const mirrorFrames=[$('mirror-left'),$('mirror-right')];
mirrorFrames.forEach((frame,i)=>styleMirror(frame,i===1));
let rearMirrors;
const keys=new Set();
const fingers=new Map();
const options={lookDown:0,mode:'loading',snap:true,driveMotion:0,wheelAngle:0,viewHeading:0,rpm:850,graphics:'high',motionScale:1,showMirrors:true};
let cameraYaw=0;
const hudFields=Object.fromEntries(['score','live-best','distance','speed','gear','combo']
  .map(id=>[id,$(id)]));
const rpmMeter=$('rpm-meter');
const exitList=$('upcoming-exits');
let firstListedExit;
let world,compatibilityWorld,webglWorld,webglLoading;
let best=Math.max(0,Number(prefs.get('best','0'))||0);
const savedBank=Number(prefs.get('cash-bank','0'));
let bank=Number.isSafeInteger(savedBank)&&savedBank>0?savedBank:0;
const dollars=value=>'$'+value.toLocaleString('en-US');
const stageTime=seconds=>{
  const hundredths=Math.floor(seconds*100);
  return Math.floor(hundredths/6000)+':'+String(Math.floor(hundredths/100)%60).padStart(2,'0')+'.'+String(hundredths%100).padStart(2,'0');
};
let elapsed=0, last=0, hudClock=0, noticeTime=0, flash=0;
let shiftFeedbackUntil=0;
const fpsCounter=$('fps-counter');
let fpsSince=0, fpsFrames=0;
const start=$('start');
const cashStart=$('cash-start');
const hardStart=$('cash-hard-start');
const mountainStart=$('mountain-start');
const mountainManualStart=$('mountain-manual-start');
// Automatic and full-manual stage times are kept separately.
const mountainPref=manual=>manual?'mountain-manual-best':'mountain-best';
const mountainBests={auto:Number(prefs.get(mountainPref(false),'0'))||0,manual:Number(prefs.get(mountainPref(true),'0'))||0};
const mountainBestFor=manual=>mountainBests[manual?'manual':'auto'];
const onlineStart=$('online-start');
const roomServer=$('room-server');
const driverName=$('driver-name');
const roomCode=$('room-code');
roomServer.value=prefs.get('room-server',globalThis.NIGHTSHIFT_ROOM_SERVER??'');
driverName.value=prefs.get('driver-name','');
const online=new OnlineDrive({
  room:showRoom,
  start(){
    setText($('driving-room-code'),online.room.code);
    newRun('online');
  },
  error(text){showRoomStatus(text);},
  waiting(){showRoomStatus('Waiting for the room server to wake up…',true);},
  disconnect(text){openOnline();showRoomStatus(text);},
  shiftBlocked(){shiftFeedbackUntil=elapsed+1;},
});
const trafficSlider=$('traffic-density');
const settingsDialog=$('settings');

// Secret: press 0 and enter the code to raise the speed cap to 210 mph
// (RESET_CODE puts it back to 150). It is saved, and applies to every run
// except online rooms.
const SPEED_CODE='1234', RESET_CODE='4321';
const codeDialog=$('code-prompt');
const codeInput=$('code-input');
const codeMessage=$('code-message');
let speedUnlocked=prefs.get('speed-unlock','off')==='on';
function applySpeedCap() {
  drive.topSpeed=speedUnlocked && drive.runMode!=='online' ? UNLOCKED_SPEED : MAX_SPEED;
}
function openCodePrompt() {
  if(codeDialog.open || options.mode==='lobby' || options.mode==='loading') return;
  if(options.mode==='playing') togglePause();
  clearInputs();
  codeInput.value='';
  setText(codeMessage,speedUnlocked?'Speed cap is 210 MPH.':'');
  codeDialog.showModal();
  codeInput.focus();
}
$('code-form').addEventListener('submit',event=>{
  event.preventDefault();
  const code=codeInput.value.trim();
  if(code===SPEED_CODE || code===RESET_CODE) {
    speedUnlocked=code===SPEED_CODE;
    prefs.set('speed-unlock',speedUnlocked?'on':'off');
    applySpeedCap();
    setText(codeMessage,!speedUnlocked ? 'Reset: speed cap back to 150 MPH.'
      : drive.runMode==='online' ? 'Unlocked: 210 MPH in offline runs.' : 'Unlocked: speed cap raised to 210 MPH.');
    codeMessage.classList.remove('wrong');
    setTimeout(()=>codeDialog.close(),900);
  } else {
    setText(codeMessage,'Wrong code.');
    codeMessage.classList.add('wrong');
    codeInput.select();
  }
});
$('code-cancel').addEventListener('click',()=>codeDialog.close());
const settings=connectSettings(settingsDialog,prefs,values=>{
  audio.volume=Number(values.volume)/100;
  const graphicsChanged=options.graphics!==values.graphics;
  options.graphics=values.graphics;
  options.motionScale=values.motion==='reduced' ? .22 : 1;
  options.showMirrors=values.mirrors;
  document.body.dataset.hud=values['hud-layout'];
  for(const canvas of mirrorFrames) canvas.parentElement.hidden=!options.showMirrors;
  if(world && graphicsChanged) selectRenderer();
  options.snap=true;
});
function openSettings() {
  const paused=options.mode==='paused';
  let locked='';
  if(paused && drive.cashRun) locked='Traffic is fixed at '+drive.trafficDensity+'% for this Cash Run.';
  if(paused && drive.mountain) locked='Traffic is off on the canyon stage.';
  if(paused && drive.runMode==='online') locked='Traffic is fixed at 75% while driving with friends.';
  settings.open(locked);
}


function setText(element,value) { if(element.textContent!==value) element.textContent=value; }
function active(key) { return keys.has(key) || [...fingers.values()].includes(key); }
function renderPrefs() {
  setText($('menu-bank'),dollars(bank));
  setText($('sound').lastElementChild,audio.enabled?'ON':'OFF');
  $('sound').setAttribute('aria-pressed',String(audio.enabled));
  $('sound').setAttribute('aria-label',audio.enabled?'Mute sound':'Enable sound');
}
function updateBest() {
  if(drive.score>best) {
    best=drive.score;
    prefs.set('best',String(best));
  }
  setText($('menu-best'),best?formatted(best):'—');
}
function mode(state) {
  if(state!=='menu' && state!=='paused' && settingsDialog.open) settingsDialog.close();
  if(state!=='playing') {
    document.body.classList.remove('looking-down');
    if(options.lookDown) {options.lookDown=0;options.snap=true;}
  }
  options.mode=state;
  document.body.dataset.mode=state;
  $('pause-screen').hidden=state!=='paused';
  $('results').hidden=state!=='results';
  $('online-screen').hidden=state!=='lobby';
  $('pause').setAttribute('aria-label',state==='paused'?'Resume':'Pause');
  fpsCounter.hidden=state!=='playing';
  fpsSince=fpsFrames=0;
  setText(fpsCounter,'— FPS');
  if(state!=='playing') audio.mute();
}
function clearInputs() {
  keys.clear();
  fingers.clear();
  for(const button of $('touch').querySelectorAll('button')) button.classList.remove('active');
}
function showRoomStatus(text,busy=false) {
  setText($('online-status'),text);
  $('create-room').disabled=busy;
  $('join-room').disabled=busy;
}
function openOnline() {
  clearInputs();
  options.snap=true;
  $('room-form').hidden=false;
  $('room-lobby').hidden=true;
  showRoomStatus('');
  mode('lobby');
  driverName.focus();
}
function showRoom(room) {
  $('room-form').hidden=true;
  $('room-lobby').hidden=false;
  $('share-code').value=room.code;
  const host=online.id===room.host;
  $('room-drive').hidden=!host;
  $('room-drive').disabled=room.players.length<2 || room.started;
  $('online-roster').replaceChildren(...room.players.map(player=>{
    const row=document.createElement('li');
    row.textContent=player.name+(player.id===room.host?' · Host':'')+(player.id===online.id?' · You':'');
    return row;
  }));
  showRoomStatus(room.players.length<2?'Waiting for a friend to join.':host?'Ready when you are.':'Waiting for the host to start.');
}
function enterRoom(type) {
  const code=roomCode.value.trim().toUpperCase();
  if(type==='join' && !/^[A-Z2-9]{6}$/.test(code)) {
    showRoomStatus('Enter the six-character code from your friend.');
    roomCode.focus();
    return;
  }
  prefs.set('driver-name',driverName.value.trim());
  prefs.set('room-server',roomServer.value.trim());
  showRoomStatus('Connecting to the room server…',true);
  audio.unlock();
  online.connect(roomServer.value,{type,name:driverName.value,code});
}
function showFriends(data) {
  if(!data) return;
  const list=$('friends-distance');
  if(!data.friends.length) {
    if(!list.firstElementChild?.classList.contains('alone')) {
      const row=document.createElement('li');
      row.className='alone';
      row.textContent='You’re the only driver left.';
      list.replaceChildren(row);
    }
  } else {
    if(list.children.length!==data.friends.length || list.firstElementChild.classList.contains('alone')) {
      list.replaceChildren(...data.friends.map(()=>{
        const row=document.createElement('li');
        row.append(document.createElement('span'),document.createElement('span'));
        return row;
      }));
    }
    data.friends.forEach(({name,s,color},index)=>{
      const row=list.children[index];
      row.style.setProperty('--friend-color',color);
      setText(row.firstElementChild,name);
      setText(row.lastElementChild,Math.abs(s)<3 ? 'Alongside' :
        distanceInMiles(Math.abs(s))+' mi '+(s>0?'ahead':'back'));
    });
  }
  $('room-limit').hidden=!data.limited;
}
function newRun(runMode=drive.runMode,manual=runMode===drive.runMode && drive.manualOnly) {
  updateBest();
  const isOnline=runMode==='online';
  const isMountain=runMode==='mountain';
  setTrack(isMountain?'mountain':'freeway');
  firstListedExit=undefined;
  drive.reset(isOnline?0:Number(trafficSlider.value),runMode,{manual});
  applySpeedCap();
  $('friends-hud').hidden=!isOnline;
  $('friends-distance').replaceChildren();
  $('room-limit').hidden=true;
  $('restart').hidden=isOnline;
  setText($('pause-title'),isOnline?'ONLINE MENU':'PAUSED');
  setText($('pause-kicker'),isOnline?'FRIENDS KEEP DRIVING':'RUN ON HOLD');
  setText($('leave'),isOnline?'LEAVE ROOM':'MAIN MENU');
  document.body.dataset.run=runMode;
  $('cash-hud').hidden=!drive.cashRun;
  $('casual-score').hidden=drive.cashRun || isOnline;
  $('locked-traffic').hidden=!drive.cashRun && !isMountain;
  if(isMountain) setText($('locked-traffic'),'No traffic on the canyon stage'+(drive.manualOnly?' · Manual gears only':''));
  setText($('score-label'),isMountain?'STAGE TIME':'RUN SCORE');
  if(drive.cashRun) setText($('locked-traffic'),
    drive.trafficDensity+'% traffic locked'+(drive.cashRules.manual?' · Manual gears only':''));
  clearInputs();
  noticeTime=flash=0;
  shiftFeedbackUntil=0;
  $('notice').style.opacity='0';
  $('impact').style.opacity='0';
  world.kick=0;
  options.snap=true;
  options.driveMotion=0;
  options.wheelAngle=0;
  mode('playing');
  document.activeElement?.blur();
  audio.unlock();
  updateHUD(engineRpm(drive.speed,drive.gear,false,drive.topSpeed));
}
function goMenu() {
  online.close();
  setTrack('freeway');
  updateBest();
  clearInputs();
  $('impact').style.opacity='0';
  options.snap=true;
  options.driveMotion=0;
  options.wheelAngle=0;
  mode('menu');
  start.focus();
}
function togglePause() {
  if(options.mode==='playing') {
    clearInputs();
    mode('paused');
    $('resume').focus();
  } else if(options.mode==='paused') {
    if(drive.runMode!=='online') drive.setTrafficDensity(Number(trafficSlider.value));
    mode('playing');
    document.activeElement?.blur();
    audio.unlock();
  }
}
function toggleAudio() {
  audio.enabled=!audio.enabled;
  prefs.set('sound',audio.enabled?'on':'off');
  if(audio.enabled) audio.unlock();
  else audio.mute();
  renderPrefs();
}

function updateHUD(rpm) {
  const exits=drive.mountain ? [] : upcomingExits(drive.distance);
  setText($('current-highway'),drive.mountain ? 'CANYON ROAD' : currentHighway(drive.distance));
  setText($('exits-heading'),drive.mountain ? 'Mountain stage' : 'Upcoming exits');
  const first=exits[0]??null;
  if(first!==firstListedExit) {
    firstListedExit=first;
    exitList.replaceChildren(...exits.map(exit=>{
      const row=document.createElement('li');
      const number=document.createElement('span');
      number.className='exit-number';
      number.textContent=exit.number || '—';
      const name=document.createElement('span');
      name.textContent=exit.name;
      row.append(number,name,document.createElement('span'));
      return row;
    }));
    $('route-complete').hidden=exits.length>0 || drive.mountain;
  }
  exits.forEach((exit,i)=>setText(exitList.children[i].lastElementChild,remainingDistance(exit.distance-drive.distance)));
  const values={
    score:formatted(drive.score),'live-best':formatted(best),
    distance:distanceInMiles(drive.distance),
    speed:String(speedInMph(drive.speed)),gear:String(drive.gear),
    combo:'×'+Math.min(drive.combo,8)
  };
  if(drive.mountain) {
    values.score=stageTime(drive.runTime);
    const record=mountainBestFor(drive.manualOnly);
    values['live-best']=record?stageTime(record):'—';
  }
  for(const [key,value] of Object.entries(values)) setText(hudFields[key],value);
  $('gear').setAttribute('aria-label',`Gear ${drive.gear}`);
  setText($('shift-mode'),drive.automatic?'AUTO':'MANUAL');
  setText($('rpm-text'),`${rpm.toLocaleString('en-US')} RPM`);
  rpmMeter.setAttribute('aria-valuenow',String(rpm));
  rpmMeter.classList.toggle('at-redline',rpm===REDLINE_RPM);
  $('rpm-fill').style.width=`${rpm/TACH_MAX_RPM*100}%`;
  const shiftAtRedline=!drive.automatic && rpm===REDLINE_RPM && drive.gear<GEAR_SPEED_LIMITS.length
    && GEAR_SPEED_LIMITS[drive.gear-1]<drive.topSpeed;
  const feedback=elapsed<shiftFeedbackUntil ? 'SLOW DOWN TO SHIFT' : shiftAtRedline ? 'SHIFT UP' : '';
  setText($('shift-feedback'),feedback);
  if(drive.cashRun) updateCashHUD();
  $('combo-panel').classList.toggle('active',drive.combo>0);
  $('combo-timer').style.transform=`scaleX(${drive.comboTime/5.3})`;
}
function updateCashHUD() {
  setText($('cash-unbanked'),dollars(drive.unbanked));
  setText($('cash-bank'),dollars(bank));
  setText($('collision-count'),drive.collisions+' / '+COLLISION_LIMIT);
  $('collision-meter').value=drive.collisions;
  const ramp=drive.ramp??CASH_RAMPS.find(candidate=>drive.distance<candidate.entryEnd);
  let hint='';
  if(drive.ramp) hint='Payout line in '+remainingDistance(drive.ramp.finish-drive.distance);
  else if(ramp && drive.distance>=ramp.start) hint=ramp.label+' · TAKE RIGHT RAMP';
  else if(ramp) hint=ramp.label+' · Cash-out ramp in '+remainingDistance(ramp.start-drive.distance);
  setText($('cash-exit-help'),hint);
}

function shiftGear(direction) {
  if(options.mode!=='playing') return;
  if(drive.runMode==='online') {
    shiftFeedbackUntil=0;
    online.shift(direction);
    return;
  }
  if(drive.shift(direction)) shiftFeedbackUntil=0;
  else if(direction<0 && drive.gear>1) shiftFeedbackUntil=elapsed+1;
  updateHUD(engineRpm(drive.speed,drive.gear,active('KeyW')||active('ArrowUp'),drive.topSpeed));
}
function notice(event) {
  const target=$('notice');
  setText(target.firstElementChild,event.label);
  let detail='';
  if(event.points) detail='+'+event.points.toLocaleString()+(event.multiplier>1?'  /  ×'+event.multiplier:'');
  target.classList.toggle('alert',event.type==='hit');
  setText(target.lastElementChild,detail);
  noticeTime=event.type==='pass'?1.4:2.1;
}
function processEvents() {
  const messages=drive.events.splice(0).filter(event=>event.type!=='end');
  let message;
  for(const event of messages) {
    if(event.type==='scrape') {
      world.onImpact(.25+event.strength*.36);
      audio.impact(event);
      continue;
    }
    if(event.type==='hit') {
      flash=.17+event.strength*.29;
      world.onImpact();
      audio.impact(event);
    }
    if(event.type==='pass') audio.pass();
    if(!message || event.type==='hit') {
      message=event;
    }
  }
  if(message) notice(message);
  updateBest();
}
function finish() {
  if(drive.cashRun) {
    if(drive.payout>0) {
      bank+=drive.payout;
      prefs.set('cash-bank',String(bank));
      renderPrefs();
    }
    updateCashHUD();
  }
  const isOnline=drive.runMode==='online';
  const stageDone=drive.mountain && drive.end==='STAGE COMPLETE';
  const record=mountainBestFor(drive.manualOnly);
  const newRecord=stageDone && (!record || drive.runTime<record);
  if(newRecord) {
    mountainBests[drive.manualOnly?'manual':'auto']=drive.runTime;
    prefs.set(mountainPref(drive.manualOnly),String(drive.runTime));
  }
  $('result-score-row').hidden=isOnline;
  $('retry').hidden=isOnline;
  setText($('back'),isOnline?'LEAVE ROOM':'MAIN MENU');
  $('result-payout-row').hidden=!drive.cashRun;
  $('result-bank-row').hidden=!drive.cashRun;
  setText($('result-payout'),dollars(drive.payout));
  setText($('result-bank'),dollars(bank));
  setText($('result-title'),drive.end);
  setText($('result-score-label'),drive.mountain?(newRecord?'NEW BEST TIME':'STAGE TIME'):'RUN SCORE');
  setText($('result-score'),drive.mountain?stageTime(drive.runTime):drive.score.toLocaleString());
  setText($('result-distance'),distanceInMiles(drive.distance)+' MI');
  $('impact').style.opacity='0';
  clearInputs();
  mode('results');
  $(isOnline?'back':'retry').focus();
}

const driverKeys=new Set(['KeyW','KeyA','KeyS','KeyD','KeyV','ArrowUp','ArrowLeft','ArrowDown','ArrowRight','Space']);
window.addEventListener('keydown',event=>{
  if(event.metaKey||event.ctrlKey||event.altKey||settingsDialog.open||codeDialog.open) return;
  const key=event.code;
  if(options.mode==='lobby') {
    if(key==='Escape') {event.preventDefault();goMenu();}
    return;
  }
  if(driverKeys.has(key)&&options.mode==='playing') {
    event.preventDefault();
    keys.add(key);
  }
  if(event.repeat) return;
  if(key==='KeyE') shiftGear(1);
  if(key==='KeyQ') shiftGear(-1);
  if(key==='Escape') { event.preventDefault();togglePause(); }
  if(key==='KeyM') toggleAudio();
  if(key==='KeyG') settings.set('mirrors',!options.showMirrors);
  if(key==='Digit0'||key==='Numpad0') { event.preventDefault();openCodePrompt(); }
  if(key==='Enter' && options.mode==='menu' && document.activeElement?.tagName!=='BUTTON') newRun('casual');
});
window.addEventListener('pointerdown',event=>{
  if(options.mode!=='playing' || event.pointerType!=='mouse' || event.target.closest('button')) return;
  if(event.button===0) shiftGear(1);
  if(event.button===2) shiftGear(-1);
});
window.addEventListener('contextmenu',event=>{
  if(options.mode==='playing') event.preventDefault();
});
window.addEventListener('keyup',event=>keys.delete(event.code));
window.addEventListener('blur',()=>{
  clearInputs();
  if(options.mode==='playing') togglePause();
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden && options.mode==='playing') togglePause();
});
for(const button of $('touch').querySelectorAll('[data-key]')) {
  button.addEventListener('pointerdown',event=>{
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId,button.dataset.key);
    button.classList.add('active');
  });
  const release=event=>{
    fingers.delete(event.pointerId);
    if(![...fingers.values()].includes(button.dataset.key)) button.classList.remove('active');
  };
  for(const type of ['pointerup','pointercancel','lostpointercapture']) button.addEventListener(type,release);
}
for(const button of $('touch').querySelectorAll('[data-shift]')) {
  button.addEventListener('click',()=>shiftGear(Number(button.dataset.shift)));
}
start.addEventListener('click',()=>newRun('casual'));
cashStart.addEventListener('click',()=>newRun('cash'));
hardStart.addEventListener('click',()=>newRun('cash-hard'));
mountainStart.addEventListener('click',()=>newRun('mountain',false));
mountainManualStart.addEventListener('click',()=>newRun('mountain',true));
onlineStart.addEventListener('click',openOnline);
$('create-room').addEventListener('click',()=>enterRoom('create'));
$('room-form').addEventListener('submit',event=>{
  event.preventDefault();
  enterRoom('join');
});
$('room-drive').addEventListener('click',()=>{
  audio.unlock();
  online.send({type:'start'});
});
$('online-back').addEventListener('click',goMenu);
$('copy-code').addEventListener('click',async ()=>{
  const code=$('share-code');
  try {
    await navigator.clipboard.writeText(code.value);
    showRoomStatus('Room code copied.');
  } catch {
    code.select();
    showRoomStatus('The code is selected. Copy it to share.');
  }
});
$('pause').addEventListener('click',togglePause);
$('resume').addEventListener('click',togglePause);
$('sound').addEventListener('click',toggleAudio);
$('settings-open').addEventListener('click',openSettings);
$('settings-pause').addEventListener('click',openSettings);
for(const id of ['retry','restart']) $(id).addEventListener('click',()=>newRun());
for(const id of ['leave','back']) $(id).addEventListener('click',goMenu);
window.addEventListener('resize',()=>{world?.resize();options.snap=true;});
$('world').addEventListener('webglcontextlost',event=>{
  event.preventDefault();
  if(options.mode==='playing') togglePause();
});

function frame(ms) {
  const dt=last?clamp((ms-last)/1000,.001,.075):1/60;
  last=ms;
  const playing=options.mode==='playing';
  if(playing && !document.hidden) {
    if(!fpsSince) fpsSince=ms;
    else {
      fpsFrames++;
      if(ms-fpsSince>=600) {
        setText(fpsCounter,Math.round(fpsFrames*1000/(ms-fpsSince))+' FPS');
        fpsSince=ms;
        fpsFrames=0;
      }
    }
  }
  const menu=options.mode==='menu' || options.mode==='lobby';
  const connected=drive.runMode==='online' && (playing || options.mode==='paused') && online.room?.started;
  if(playing || menu || connected) elapsed+=dt;
  if(playing || connected) {
    const throttle=active('KeyW')||active('ArrowUp');
    const brake=active('KeyS')||active('ArrowDown')||active('Space');
    const steer=Number(active('KeyD')||active('ArrowRight'))-Number(active('KeyA')||active('ArrowLeft'));
    let friends;
    if(connected) {
      const controls=playing?{throttle,brake,steer}:{throttle:false,brake:true,steer:0};
      friends=online.tick(drive,ms,dt,controls);
    } else {
      const steps=Math.ceil(dt/(1/90));
      for(let i=0;i<steps;i++) drive.step(dt/steps,{throttle,brake,steer});
    }
    const motion=clamp(drive.acceleration/(drive.acceleration<0?20:12),-1,1);
    options.driveMotion=ease(options.driveMotion,motion*options.motionScale,5,dt);
    // Hairpins need far more lock than freeway lane changes.
    options.wheelAngle=drive.mountain ? -drive.wheel*2.4 : ease(options.wheelAngle,-steer*.82,9,dt);
    if(drive.events.length) processEvents();
    const rpm=engineRpm(drive.speed,drive.gear,throttle,drive.topSpeed);
    options.rpm=rpm;
    hudClock+=dt;
    if(connected) {
      setText(hudFields.speed,String(speedInMph(drive.speed)));
      setText(hudFields.gear,String(drive.gear));
    }
    if(hudClock>=.06){updateHUD(rpm);if(connected) showFriends(friends);hudClock=0;}
    noticeTime=Math.max(0,noticeTime-dt);
    flash=Math.max(0,flash-dt*1.7);
    $('notice').style.opacity=String(Math.min(1,noticeTime*2.2));
    $('impact').style.opacity=String(flash*options.motionScale);
    if(playing) audio.update({rpm,gear:drive.gear,speed:drive.speed,throttle,brake});
    if(drive.end) finish();
  }
  const animateMenu=menu && options.graphics!=='ultra';
  if(animateMenu || playing || connected || options.snap) {
    const down=playing && active('KeyV');
    options.lookDown=options.snap ? Number(down) : ease(options.lookDown,Number(down),12,dt);
    document.body.classList.toggle('looking-down',down);
    const viewDrive=menu ? preview : drive;
    const roadYaw=routeHeading(viewDrive.distance);
    // On the mountain stage the view is locked to the car, as in a real cabin.
    const lockedView=viewDrive.mountain && !menu;
    const targetYaw=lockedView ? roadYaw+viewDrive.heading : cockpitAim(roadYaw,viewDrive.heading*options.motionScale);
    cameraYaw=options.snap || lockedView ? targetYaw : followCockpitYaw(cameraYaw,targetYaw,dt);
    if(options.mode!=='paused' || options.snap || connected) options.viewHeading=cameraYaw-roadYaw;
    world.draw(viewDrive,menu && options.mode==='lobby' ? {...options,mode:'menu'} : options,dt,elapsed);
    if(world===compatibilityWorld && options.showMirrors && (playing || options.mode==='paused')) {
      rearMirrors??=mirrorFrames.map((canvas,i)=>new RearMirror(canvas,i===0?-1:1));
      const mirrorRate=30;
      for(const mirror of rearMirrors) {
        mirror.quality=options.graphics;
        mirror.draw(drive,elapsed,options.snap,mirrorRate);
      }
    }
    options.snap=false;
  }
  requestAnimationFrame(frame);
}

function activateRenderer(renderer,kind) {
  world=renderer;
  $('world').hidden=kind!=='webgl';
  $('world-2d').hidden=kind==='webgl';
  document.body.dataset.renderer=kind;
  document.body.dataset.graphics=options.graphics;
  world.setQuality(options.graphics);
  world.resize();
  options.snap=true;
}

async function loadWebGLRenderer() {
  try {
    const canvas=$('world');
    const context=canvas.getContext('webgl2',{antialias:false,powerPreference:'high-performance'});
    if(!context) return null;
    const renderer=new World(canvas,context,mirrorFrames);
    await renderer.populate();
    return renderer;
  } catch(error) {
    console.warn('Using the compatibility renderer.',error);
    return null;
  }
}

async function selectRenderer() {
  compatibilityWorld??=new CompatibilityWorld($('world-2d'),()=>{
    if(world===compatibilityWorld && options.mode!=='playing') options.snap=true;
  });
  if(webglWorld) {
    activateRenderer(webglWorld,'webgl');
    return;
  }
  activateRenderer(compatibilityWorld,'compatibility');
  webglLoading??=loadWebGLRenderer();
  webglWorld=await webglLoading;
  if(webglWorld) activateRenderer(webglWorld,'webgl');
}

async function boot() {
  try {
    await selectRenderer();
    renderPrefs();
    updateBest();
    $('settings-open').disabled=false;
    start.disabled=false;
    cashStart.disabled=false;
    hardStart.disabled=false;
    onlineStart.disabled=false;
    for(const button of [mountainStart,mountainManualStart]) {
      button.disabled=world!==webglWorld;
      if(button.disabled) button.title='Mountain mode needs WebGL 2.';
    }
    mode('menu');
    requestAnimationFrame(frame);
  } catch (error) {
    console.error(error);
    start.textContent='GARAGE UNAVAILABLE';
    const message=$('loading-error');
    message.textContent='Open Nightshift in a browser that supports Canvas 2D or WebGL 2.';
    message.hidden=false;
  }
}
boot();
