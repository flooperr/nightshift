import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { attachRooms } from './rooms.mjs';

const index=new URL('./dist/index.html',import.meta.url);
// Docker provides a built site. Plain Node hosts can also start from a clean checkout.
if(!existsSync(index)) {
  const {execFileSync}=await import('node:child_process');
  const {fileURLToPath}=await import('node:url');
  execFileSync(process.execPath,['bundle.mjs','dist/index.html'],{
    cwd:fileURLToPath(new URL('.',import.meta.url)),stdio:['ignore','ignore','inherit'],
  });
}
const site=readFileSync(index);
const compressedSite=gzipSync(site);
const port=Number(process.env.PORT || 4173);
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache',
  'X-Content-Type-Options':'nosniff','Vary':'Accept-Encoding'};
const server=createServer((req,res)=>{
  if(req.method!=='GET' && req.method!=='HEAD') {
    return res.writeHead(405,{Allow:'GET, HEAD'}).end();
  }
  const path=req.url.split('?',1)[0];
  if(path==='/health') return res.writeHead(200,{'Content-Type':'text/plain'}).end('ok');
  if(path!=='/' && path!=='/index.html') {
    return res.writeHead(404,{'Content-Type':'text/plain'}).end('Page not found');
  }
  const acceptsGzip=(req.headers['accept-encoding']??'').split(',').some(encoding=>{
    const [name,quality]=encoding.trim().toLowerCase().split(';',2);
    return name.trim()==='gzip' && (quality===undefined || Number(quality.trim().slice(2))>0);
  });
  const body=acceptsGzip ? compressedSite : site;
  if(acceptsGzip) res.setHeader('Content-Encoding','gzip');
  res.writeHead(200,{...headers,'Content-Length':body.length});
  res.end(req.method==='HEAD'?undefined:body);
});
const closeRooms=attachRooms(server);
server.listen(port,'0.0.0.0',()=>console.log('NIGHTSHIFT · http://localhost:'+server.address().port));
for(const signal of ['SIGTERM','SIGINT']) {
  process.once(signal,()=>{
    closeRooms();
    server.close();
  });
}
