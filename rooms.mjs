import { randomInt, randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { Drive, laneX, trafficBlinker, ONLINE_TICK, ONLINE_DRIVE_FIELDS } from './driving.js';
import { METERS_PER_MILE, ROUTE_LENGTH } from './route.js';

const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MAX_GAP=METERS_PER_MILE/4;
const MAX_PLAYERS=4;
const SPAWN_LANES=[2,1,3,0];
const IDLE_INPUT={throttle:false,brake:true,steer:0};
const wireNumber=value=>Math.round(value*1000)/1000;


function freshCode(rooms) {
  let code;
  do {
    code=Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('');
  } while(rooms.has(code));
  return code;
}

export class CruiseRoom {
  constructor(code) {
    this.code=code;
    this.players=new Set();
    this.host=null;
    this.started=false;
    this.anchor=0;
    this.traffic=new Drive();
    this.traffic.reset(75);
  }

  add(player) {
    if(this.started || this.players.size>=MAX_PLAYERS) return false;
    this.players.add(player);
    this.host??=player;
    player.room=this;
    return true;
  }

  remove(player) {
    this.players.delete(player);
    player.room=null;
    if(this.host===player) this.host=this.players.values().next().value;
    if(this.started && this.players.size) {
      const anchor=Math.min(...Array.from(this.players,peer=>peer.drive.distance));
      for(const car of this.traffic.traffic) car.s+=this.anchor-anchor;
      this.anchor=anchor;
    }
  }

  start() {
    if(this.started || this.players.size<2) return false;
    this.started=true;
    let slot=0;
    for(const player of this.players) {
      player.drive=new Drive();
      player.drive.reset(0,'online');
      player.slot=slot++;
      player.drive.x=laneX(SPAWN_LANES[player.slot]);
      player.input=IDLE_INPUT;
      player.inputSequence=0;
      player.ack=0;
      player.limited=false;
      player.contacts=new Set();
    }
    return true;
  }

  step(dt,now) {
    const slowest=Math.min(...Array.from(this.players,player=>player.drive.distance));
    for(const player of this.players) {
      const {drive}=player;
      const input=now-player.inputTime<400 ? player.input : IDLE_INPUT;
      // A cap on the final straight must leave enough room for the whole pack to finish.
      const limit=Math.min(ROUTE_LENGTH,slowest+MAX_GAP);
      player.limited=limit<ROUTE_LENGTH && limit-drive.distance<Math.max(2,(drive.speed+1)**2/30);
      drive.step(dt,input,{distanceLimit:limit<ROUTE_LENGTH ? limit : Infinity,simulateTraffic:false});
      player.ack=player.inputSequence;
    }
    // Keep the traffic grid centered on the last driver without shifting cars on the map.
    const anchor=Math.min(...Array.from(this.players,player=>player.drive.distance));
    this.traffic.speed=(anchor-this.anchor)/dt;
    this.anchor=anchor;
    this.traffic.updateTraffic(dt,false);
    for(const player of this.players) {
      const contacts=new Set();
      for(const car of this.traffic.traffic) {
        const id=car.i+':'+car.generation;
        const position=this.anchor+car.s;
        if(player.drive.sharedTrafficContact(car,position,id,player.contacts.has(id))) contacts.add(id);
      }
      player.contacts=contacts;
    }
  }

  roster() {
    return {type:'room',code:this.code,host:this.host?.id,started:this.started,
      players:Array.from(this.players,({id,name})=>({id,name}))};
  }

  snapshot() {
    const players=Array.from(this.players,({id,name,slot,drive,limited})=>({
      id,name,slot,limited,
      ...Object.fromEntries(ONLINE_DRIVE_FIELDS.map(key=>[key,drive[key]])),
    }));
    const traffic=this.traffic.traffic.map(car=>[
      car.i,car.generation,wireNumber(car.x),wireNumber(this.anchor+car.s),wireNumber(car.vx),
      wireNumber(car.speed),car.kind,trafficBlinker(car),car.braking,wireNumber(car.acceleration),
      car.lane,car.nextLane,wireNumber(car.mergeTime),wireNumber(car.driftTime),
    ]);
    const limit=this.anchor+MAX_GAP;
    return {type:'snapshot',players,traffic,distanceLimit:limit<ROUTE_LENGTH ? limit : null};
  }
}

function send(player,message) {
  if(player.socket.readyState===WebSocket.OPEN && player.socket.bufferedAmount<128_000) {
    player.socket.send(JSON.stringify(message));
  }
}

export function attachRooms(server) {
  const rooms=new Map();
  const sockets=new WebSocketServer({noServer:true,maxPayload:1024,perMessageDeflate:false});
  server.on('upgrade',(request,socket,head)=>{
    if(request.url!=='/rooms' || sockets.clients.size>=256) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request,socket,head,client=>sockets.emit('connection',client));
  });
  const broadcastRoom=room=>{
    const roster=room.roster();
    for(const peer of room.players) send(peer,roster);
  };
  const leave=player=>{
    const room=player.room;
    if(!room) return;
    room.remove(player);
    if(room.players.size) broadcastRoom(room);
    else rooms.delete(room.code);
  };

  sockets.on('connection',socket=>{
    const player={socket,id:randomUUID(),name:'',room:null,inputTime:0,alive:true};
    let count=0, windowStart=Date.now(), shiftTime=0;
    socket.on('error',()=>socket.terminate());
    socket.on('pong',()=>{player.alive=true;});
    socket.on('close',()=>leave(player));
    send(player,{type:'hello',id:player.id,prediction:true});
    socket.on('message',(raw,binary)=>{
      const now=Date.now();
      if(now-windowStart>=1000) {windowStart=now;count=0;}
      if(++count>90) return socket.close(1008,'Rate limit');
      if(binary) return;
      let message;
      try {message=JSON.parse(raw);} catch {return;}
      if(!message || typeof message!=='object') return;
      const {type}=message;
      const fail=text=>send(player,{type:'error',text});
      if(type==='leave') return leave(player);
      if(type==='create' || type==='join') {
        if(player.room) return;
        player.name=typeof message.name==='string' ? message.name.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,20) || 'Driver' : 'Driver';
        let room;
        if(type==='create') {
          if(rooms.size>=64) return fail('The server is full. Try again in a moment.');
          room=new CruiseRoom(freshCode(rooms));
          rooms.set(room.code,room);
        } else {
          room=rooms.get(typeof message.code==='string' ? message.code.trim().toUpperCase() : '');
          if(!room) return fail('That room code was not found.');
        }
        if(!room.add(player)) return fail(room.started?'That drive has already started.':'That room is full.');
        broadcastRoom(room);
      }
      const room=player.room;
      if(!room) return;
      if(type==='start' && player===room.host) {
        if(!room.start()) return fail('At least two drivers are needed to start.');
        broadcastRoom(room);
      }
      if(!room.started) return;
      if(type==='drive') {
        if(message.seq!==undefined) {
          if(!Number.isSafeInteger(message.seq) || message.seq<=player.inputSequence) return;
          player.inputSequence=message.seq;
        }
        player.input={
          throttle:message.throttle===true,brake:message.brake===true,
          steer:message.steer===1 ? 1 : message.steer===-1 ? -1 : 0,
        };
        player.inputTime=now;
      }
      const direction=type==='shift' ? message.direction : type==='drive' ? message.shift : undefined;
      if((direction===1 || direction===-1) && now-shiftTime>=85 && !player.drive.end) {
        shiftTime=now;
        if(!player.drive.shift(direction) && direction===-1 && player.drive.gear>1) {
          send(player,{type:'shiftBlocked'});
        }
      }
    });
    socket.checkAlive=()=>{
      if(!player.alive) return socket.terminate();
      player.alive=false;
      socket.ping();
    };
  });

  let ticks=0;
  let previous=performance.now(), pending=0;
  const timer=setInterval(()=>{
    const current=performance.now();
    pending=Math.min(pending+(current-previous)/1000,.12);
    previous=current;
    while(pending>=ONLINE_TICK) {
      pending-=ONLINE_TICK;
      ticks++;
      for(const room of rooms.values()) {
        if(!room.started) continue;
        room.step(ONLINE_TICK,Date.now());
        if(ticks%2) continue;
        const shared=JSON.stringify(room.snapshot()).slice(0,-1);
        for(const player of room.players) {
          const receipt=JSON.stringify({ack:player.ack,contacts:[...player.contacts],events:player.drive.events.splice(0)});
          if(player.socket.readyState===WebSocket.OPEN && player.socket.bufferedAmount<128_000) {
            player.socket.send(shared+','+receipt.slice(1));
          }
        }
      }
    }
  },10);
  const heartbeat=setInterval(()=>{
    for(const socket of sockets.clients) if(socket.readyState===WebSocket.OPEN) socket.checkAlive();
  },15_000);
  let closed=false;
  const close=()=>{
    if(closed) return;
    closed=true;
    clearInterval(timer);
    clearInterval(heartbeat);
    for(const socket of sockets.clients) socket.terminate();
    sockets.close();
  };
  server.once('close',close);
  return close;
}
