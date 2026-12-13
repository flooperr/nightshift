import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,copyFile,writeFile,mkdir,rm,readFile,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {WebSocket} from 'ws';

// Run the server with only the modules copied into the final Docker stage.
// A fixture keeps the test independent of an existing dist/ or a prior build.
test('production file set boots, serves the game and accepts room connections',{timeout:12000},async t=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const dir=await mkdtemp(join(tmpdir(),'nightshift-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const dockerfile=await readFile(join(root,'Dockerfile'),'utf8');
  const sources=dockerfile.match(/^COPY --from=build (.+) \.\/$/m)[1].split(/\s+/);
  for(const source of sources) {
    const filename=source.replace(/^\/app\//,'');
    await copyFile(join(root,filename),join(dir,filename));
  }
  await symlink(join(root,'node_modules'),join(dir,'node_modules'),'junction');
  await mkdir(join(dir,'dist'));
  await writeFile(join(dir,'dist/index.html'),'Nightshift');
  const child=spawn(process.execPath,['server.mjs'],{
    cwd:dir,env:{...process.env,NODE_ENV:'production',PORT:'0'},stdio:['ignore','pipe','pipe']
  });
  let errors='';
  child.stderr.on('data',data=>errors+=data);
  t.after(async()=>{
    if(child.exitCode===null && !child.signalCode) {
      const exited=once(child,'exit');
      child.kill();
      await exited;
    }
  });
  const started=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>null)]);
  assert.ok(started,errors);
  const port=String(started[0]).match(/localhost:(\d+)/)[1];
  const url='http://127.0.0.1:'+port;
  assert.equal(await (await fetch(url+'/health')).text(),'ok');
  for(const path of ['/','/?v=1','/index.html?v=1']) {
    const response=await fetch(url+path);
    assert.equal(response.status,200);
    assert.equal(await response.text(),'Nightshift');
  }
  assert.equal((await fetch(url+'/missing')).status,404);
  const socket=new WebSocket('ws://127.0.0.1:'+port+'/rooms');
  try {
    const [raw]=await once(socket,'message');
    assert.equal(JSON.parse(raw).type,'hello');
  } finally {socket.terminate();}
});
