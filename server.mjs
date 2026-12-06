import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { attachRooms } from './rooms.mjs';

const site=readFileSync(new URL('./dist/index.html',import.meta.url));
const port=Number(process.env.PORT || 4173);
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache',
  'X-Content-Type-Options':'nosniff'};
const server=createServer((req,res)=>{
  if(req.method!=='GET' && req.method!=='HEAD') {
    return res.writeHead(405,{Allow:'GET, HEAD'}).end();
  }
  if(req.url==='/health') return res.writeHead(200,{'Content-Type':'text/plain'}).end('ok');
  if(req.url!=='/' && !req.url.startsWith('/?') && req.url!=='/index.html') {
    return res.writeHead(404,{'Content-Type':'text/plain'}).end('Page not found');
  }
  res.writeHead(200,{...headers,'Content-Length':site.length});
  res.end(req.method==='HEAD'?undefined:site);
});
const closeRooms=attachRooms(server);
server.listen(port,'0.0.0.0',()=>console.log('NIGHTSHIFT · http://localhost:'+server.address().port));
for(const signal of ['SIGTERM','SIGINT']) {
  process.once(signal,()=>{
    closeRooms();
    server.close();
  });
}
