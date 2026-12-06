import { BARRIER_FACE, Drive, clamp, ONLINE_DRIVE_FIELDS, ONLINE_TICK } from './driving.js';

const MAX_PENDING_INPUTS=60;
const correctionFields=['x','distance','lateralSlope','speed'];
const maxCorrection={x:2.5,distance:8,lateralSlope:.3,speed:6};
const newOffsets=()=>({x:0,distance:0,lateralSlope:0,speed:0});

export class DriverPrediction {
  constructor() {
    this.drive=new Drive(()=>.5);
    this.drive.reset(0,'online');
    this.pending=[];
    this.offset=newOffsets();
    this.sequence=0;
    this.ready=false;
    this.distanceLimit=Infinity;
    this.accumulator=0;
    this.end='';
    this.limited=false;
  }

  step(command) {
    if(this.drive.end) return;
    if(command.shift) this.drive.shift(command.shift);
    this.drive.step(ONLINE_TICK,command,{distanceLimit:this.distanceLimit,simulateTraffic:false});
    this.drive.events.length=0;
  }

  reconcile(state,ack,limit,impact) {
    const before=Object.fromEntries(correctionFields.map(key=>[key,this.drive[key]+this.offset[key]]));
    this.pending=this.pending.filter(input=>input.seq>ack);
    this.distanceLimit=limit??Infinity;
    this.end=state.end;
    this.limited=state.limited;
    for(const key of ONLINE_DRIVE_FIELDS) this.drive[key]=state[key];
    this.drive.events.length=0;
    for(const command of this.pending) this.step(command);
    for(const key of correctionFields) {
      const delta=before[key]-this.drive[key];
      this.offset[key]=this.ready && !state.end && Math.abs(delta)<maxCorrection[key] &&
        !(impact && (key==='speed' || key==='lateralSlope')) ? delta : 0;
    }
    this.ready=true;
  }

  advance(dt,controls,send) {
    this.accumulator=Math.min(this.accumulator+dt,ONLINE_TICK*5);
    while(this.accumulator+1e-8>=ONLINE_TICK) {
      this.accumulator-=ONLINE_TICK;
      if(this.pending.length>=MAX_PENDING_INPUTS || this.end) continue;
      const command={type:'drive',seq:++this.sequence,...controls};
      if(this.shift) command.shift=this.shift;
      if(!send(command)) continue;
      this.shift=0;
      this.pending.push(command);
      if(this.ready) this.step(command);
    }
    const decay=Math.exp(-dt*20);
    for(const key of correctionFields) this.offset[key]*=decay;
  }

  apply(drive) {
    for(const key of ONLINE_DRIVE_FIELDS) drive[key]=this.drive[key];
    // Ease only network corrections. Fresh controls still change the predicted state immediately.
    for(const key of correctionFields) drive[key]+=this.offset[key];
    drive.x=clamp(drive.x,.91-BARRIER_FACE,BARRIER_FACE-.91);
    drive.distance=clamp(drive.distance,0,this.distanceLimit);
    drive.speed=Math.max(0,drive.speed);
    drive.end=this.end;
  }
}

export const FRIEND_COLORS=['#53dcff','#e9aafd','#86efac','#ffd38f'];
const sampleFields=['x','distance','vx','speed','lateralSlope','acceleration'];

function blend(car,previous,t) {
  if(!previous) return car;
  const result={...car};
  for(const key of sampleFields) {
    if(key in car) result[key]=previous[key]+(car[key]-previous[key])*t;
  }
  return result;
}

function endpoint(configured) {
  const value=configured.trim();
  if(!value && location.protocol==='file:') throw new Error('Open the hosted game or enter the room server URL.');
  const url=new URL(value || '/rooms',location.href);
  if(url.protocol==='https:') url.protocol='wss:';
  if(url.protocol==='http:') url.protocol='ws:';
  if(!['ws:','wss:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Enter a WebSocket URL ending in /rooms.');
  }
  if(location.protocol==='https:' && url.protocol!=='wss:') {
    throw new Error('This website needs a secure wss:// room server.');
  }
  if(url.pathname==='/') url.pathname='/rooms';
  return url;
}

export class OnlineDrive {
  constructor(handlers) {
    this.handlers=handlers;
    this.reset();
  }

  reset() {
    this.id=null;
    this.room=null;
    this.frames=[];
    this.events=[];
    this.lastInput=-Infinity;
    this.lastShift=-Infinity;
    this.prediction=null;
    this.authoritative=null;
  }

  connect(server,message) {
    this.close();
    try {
      const socket=new WebSocket(endpoint(server));
      this.socket=socket;
      const timeout=setTimeout(()=>socket.close(),6500);
      socket.addEventListener('open',()=>{
        if(this.socket===socket) this.send(message);
      });
      socket.addEventListener('message',event=>{
        if(this.socket!==socket) return;
        let message;
        try {message=JSON.parse(event.data);} catch {return;}
        switch(message.type) {
          case 'hello':
            clearTimeout(timeout);
            this.id=message.id;
            if(message.prediction===true) this.prediction=new DriverPrediction();
            break;
          case 'room': {
            const start=message.started && !this.room?.started;
            this.room=message;
            this.handlers.room(message);
            if(start) this.handlers.start();
            break;
          }
          case 'snapshot':
            if(!this.room?.started || !Array.isArray(message.traffic) || !Array.isArray(message.players)) break;
            this.frames.push({
              at:performance.now(),players:new Map(message.players.map(car=>[car.id,car])),
              traffic:new Map(message.traffic.map(([i,generation,x,distance,vx,speed,kind,blinker,braking])=>[
                i+':'+generation,{i,x,distance,vx,speed,kind,blinker,braking},
              ])),
            });
            if(this.frames.length>8) this.frames.shift();
            const self=message.players.find(car=>car.id===this.id);
            if(this.prediction && self && Number.isSafeInteger(message.ack)) {
              this.authoritative={state:self,ack:message.ack,limit:message.distanceLimit,
                impact:this.authoritative?.impact || message.events.some(event=>event.type==='hit')};
            }
            this.events.push(...message.events);
            if(this.events.length>12) this.events.splice(0,this.events.length-12);
            break;
          case 'error': this.handlers.error(message.text); break;
          case 'shiftBlocked': this.handlers.shiftBlocked(); break;
        }
      });
      socket.addEventListener('close',()=>{
        clearTimeout(timeout);
        if(this.socket!==socket) return;
        const connected=Boolean(this.id);
        this.socket=null;
        this.reset();
        this.handlers.disconnect(connected?'Disconnected from the room.':'Room server unavailable. Check the server address.');
      });
    } catch(error) {
      this.handlers.disconnect(error instanceof TypeError?'Enter a valid room server URL.':error.message);
    }
  }

  send(message) {
    if(this.socket?.readyState===WebSocket.OPEN && this.socket.bufferedAmount<8192) {
      this.socket.send(JSON.stringify(message));
      return true;
    }
    return false;
  }

  close() {
    const socket=this.socket;
    this.socket=null;
    socket?.close();
    this.reset();
  }

  shift(direction) {
    if(!this.prediction) {
      this.send({type:'shift',direction});
      return;
    }
    const now=performance.now();
    if(now-this.lastShift<100) return;
    this.lastShift=now;
    this.prediction.shift=direction;
  }

  input(ms,controls) {
    if(ms-this.lastInput<33) return;
    this.lastInput=ms;
    this.send({type:'drive',...controls});
  }

  tick(drive,ms,dt,controls) {
    if(this.prediction) {
      if(this.authoritative) {
        const {state,ack,limit,impact}=this.authoritative;
        this.prediction.reconcile(state,ack,limit,impact);
        this.authoritative=null;
      }
      this.prediction.advance(dt,controls,message=>this.send(message));
    } else {
      this.input(ms,controls);
    }
    if(!this.frames.length) return null;
    const time=ms-85;
    while(this.frames.length>2 && this.frames[1].at<=time) this.frames.shift();
    const [a,b=a]=this.frames;
    const mix=a===b ? 1 : clamp((time-a.at)/Math.max(1,b.at-a.at),0,1);
    const newest=b.players.get(this.id);
    if(!newest) return null;
    const self=blend(newest,a.players.get(this.id),mix);
    if(this.prediction?.ready) this.prediction.apply(drive);
    else for(const key of [...sampleFields,'gear','manualShiftTime','end']) drive[key]=self[key];
    drive.events.push(...this.events.splice(0));
    drive.traffic=Array.from(b.traffic,([id,car])=>{
      const smooth=blend(car,a.traffic.get(id),mix);
      smooth.s=smooth.distance-drive.distance;
      return smooth;
    });
    const friends=[];
    for(const [id,car] of b.players) {
      if(id===this.id) continue;
      const peer=blend(car,a.players.get(id),mix);
      const s=peer.distance-drive.distance;
      const color=FRIEND_COLORS[car.slot]??FRIEND_COLORS[0];
      friends.push({name:peer.name,s,color});
      drive.traffic.push({...peer,s,i:0,kind:0,blinker:0,braking:peer.acceleration < -2,color,isFriend:true});
    }
    return {friends,limited:this.prediction?.ready ? this.prediction.limited : self.limited};
  }
}
