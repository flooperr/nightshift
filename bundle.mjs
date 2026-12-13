import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { TRAFFIC_MODELS } from './traffic-visuals.js';

const cwd=fileURLToPath(new URL('.',import.meta.url));
const output=resolve(process.argv[2]||'Nightshift.html');
const read=path=>readFileSync(new URL(path,import.meta.url));
const data=(path,mime)=>`data:${mime};base64,${read(path).toString('base64')}`;
const args=['main.js','--bundle','--format=iife','--minify','--legal-comments=inline','--charset=utf8'];
const esbuild=process.env.ESBUILD_BINARY;
const script=execFileSync(esbuild||'npx',esbuild?args:['--no-install','esbuild',...args],{
  cwd,encoding:'utf8',maxBuffer:16*1024*1024,
});
const modelNames=[...TRAFFIC_MODELS.map(model=>model.name),'cockpit'];
const models=Object.fromEntries([...modelNames,...modelNames.map(name=>name+'-low')].map(name=>[
  name,data(`./assets/${name}.glb`,'model/gltf-binary'),
]));
const layers=Object.fromEntries(['fascia','wheel','pavement','traffic','stingray','fasciaLamp','wheelLamp'].map(name=>[name,data('./assets/'+name+'.webp','image/webp')]));
layers.sky=data('./assets/foothills.png','image/png');
const css=read('./style.css').toString().replace(/\.\/assets\/(display|text)\.woff2/g,
  (_,font)=>data(`./assets/${font}.woff2`,'font/woff2'));
const fontNotices=['BARLOW','SPACE-GROTESK'].map(font=>read(`./assets/${font}-LICENSE.txt`).toString()).join('\n\n');
const license=read('./vendor/THREE-LICENSE.txt').toString()+'\n\n'+fontNotices;
const roomServer=JSON.stringify(process.env.NIGHTSHIFT_ROOM_SERVER || '').replaceAll('<','\\u003c');
const html=read('./index.html').toString()
  .replace('  <link rel="stylesheet" href="./style.css">',()=>`  <style>${css}</style>`)
  .replace('<script type="module" src="./main.js"></script>',()=>`<!--\n${license.replaceAll('--','—')}\n-->\n`+
    `<script>globalThis.NIGHTSHIFT_ROOM_SERVER=${roomServer};globalThis.NIGHTSHIFT_CABIN=${JSON.stringify(layers)};globalThis.NIGHTSHIFT_MODELS=${JSON.stringify(models)};\n${script.replace(/<\/script/gi,'<\\/script')}</script>`);
mkdirSync(dirname(output),{recursive:true});
writeFileSync(output,html);
console.log(output);
