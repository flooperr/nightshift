import { clamp } from './driving.js';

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
    }
  }

  close() {
    const socket=this.socket;
    this.socket=null;
    socket?.close();
    this.reset();
  }

  input(ms,controls) {
    if(ms-this.lastInput<33) return;
    this.lastInput=ms;
    this.send({type:'drive',...controls});
  }

  apply(drive,ms) {
    if(!this.frames.length) return null;
    const time=ms-85;
    while(this.frames.length>2 && this.frames[1].at<=time) this.frames.shift();
    const [a,b=a]=this.frames;
    const mix=a===b ? 1 : clamp((time-a.at)/Math.max(1,b.at-a.at),0,1);
    const newest=b.players.get(this.id);
    if(!newest) return null;
    const self=blend(newest,a.players.get(this.id),mix);
    for(const key of [...sampleFields,'gear','manualShiftTime','end']) drive[key]=self[key];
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
    return {friends,limited:self.limited};
  }
}
