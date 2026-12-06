import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { attachRooms, CruiseRoom, MAX_GAP } from '../rooms.mjs';
import { MAX_SPEED } from '../driving.js';

test('room brakes the leader at a quarter mile and lets them accelerate when a friend catches up',()=>{
  const room=new CruiseRoom('TEST22');
  const lead={id:'lead',name:'Lead'};
  const friend={id:'friend',name:'Friend'};
  assert.ok(room.add(lead));
  assert.equal(room.start(),false);
  assert.ok(room.add(friend));
  assert.ok(room.start());
  assert.equal(room.add({id:'late'}),false);
  room.traffic.traffic=[];
  lead.drive.distance=MAX_GAP-25;
  lead.drive.speed=MAX_SPEED;
  lead.drive.gear=8;
  lead.input={throttle:true,brake:false,steer:0};
  for(let tick=0;tick<120;tick++) {
    lead.inputTime=tick*1000/60;
    room.step(1/60,lead.inputTime);
    assert.ok(lead.drive.distance-friend.drive.distance<=MAX_GAP+1e-8);
  }
  assert.ok(lead.limited);
  assert.ok(lead.drive.speed<.01);
  const stopped=lead.drive.distance;
  friend.input={throttle:true,brake:false,steer:0};
  for(let tick=120;tick<300;tick++) {
    lead.inputTime=friend.inputTime=tick*1000/60;
    room.step(1/60,lead.inputTime);
    assert.ok(lead.drive.distance-friend.drive.distance<=MAX_GAP+1e-8);
  }
  assert.ok(lead.drive.distance>stopped+5);
});

test('shared traffic uses absolute road positions when the last driver leaves',()=>{
  const room=new CruiseRoom('TEST22');
  const lead={id:'lead',name:'Lead'};
  const friend={id:'friend',name:'Friend'};
  room.add(lead);
  room.add(friend);
  room.start();
  friend.drive.distance=MAX_GAP;
  const before=room.snapshot().traffic;
  room.remove(lead);
  assert.equal(room.roster().host,'friend');
  const after=room.snapshot().traffic;
  assert.equal(before.length,after.length);
  for(let i=0;i<before.length;i++) {
    assert.ok(Math.abs(before[i][3]-after[i][3])<1e-8);
  }
});

async function client(url) {
  const socket=new WebSocket(url);
  const inbox=[];
  const waiting=[];
  socket.on('message',raw=>{
    const message=JSON.parse(raw);
    const index=waiting.findIndex(entry=>entry.check(message));
    if(index<0) inbox.push(message);
    else waiting.splice(index,1)[0].resolve(message);
  });
  await once(socket,'open');
  return {
    socket,
    send:message=>socket.send(JSON.stringify(message)),
    receive(type,match=()=>true) {
      const check=message=>message.type===type && match(message);
      const index=inbox.findIndex(check);
      if(index>=0) return Promise.resolve(inbox.splice(index,1)[0]);
      return new Promise(resolve=>waiting.push({check,resolve}));
    },
  };
}

test('two WebSocket clients join by code and receive identical traffic and player positions',{timeout:6000},async t=>{
  const server=createServer();
  const stop=attachRooms(server);
  t.after(()=>{stop();server.close();});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url='ws://127.0.0.1:'+server.address().port+'/rooms';
  const [a,b]=await Promise.all([client(url),client(url)]);
  const hello=await a.receive('hello');
  a.send({type:'create',name:'Nathan'});
  const created=await a.receive('room');
  assert.match(created.code,/^[A-Z2-9]{6}$/);
  assert.equal(created.host,hello.id);
  b.send({type:'join',code:'ZZZZZ1',name:'Friend'});
  assert.match((await b.receive('error')).text,/not found/);
  b.send({type:'join',code:created.code.toLowerCase(),name:'Friend'});
  assert.equal((await b.receive('room')).players.length,2);
  a.send({type:'start'});
  await a.receive('room',room=>room.started);
  await b.receive('room',room=>room.started);
  for(let i=0;i<12;i++) {
    a.send({type:'drive',throttle:true,steer:0,brake:false});
    await new Promise(resolve=>setTimeout(resolve,30));
  }
  const moved=await a.receive('snapshot',data=>data.players[0].distance>.15);
  const shared=await b.receive('snapshot',data=>data.players[0].distance===moved.players[0].distance);
  assert.equal(shared.players[0].name,'Nathan');
  assert.ok(shared.traffic.length>25);
  assert.deepEqual(shared.traffic,moved.traffic);
  assert.deepEqual(shared.players,moved.players);
  assert.equal(shared.players[1].distance,0);
  a.socket.close();
  const newHost=await b.receive('room',room=>room.players.length===1);
  assert.equal(newHost.host,newHost.players[0].id);
});
