import {mkdir, readFile, readdir, copyFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
const files=await readdir('web',{recursive:true,withFileTypes:true});
const assets=new Map();
for(const entry of files.filter(entry=>entry.isFile())){
 const source=path.join(entry.parentPath,entry.name);
 assets.set('/'+path.relative('web',source).split(path.sep).join('/'),await readFile(source,'utf8'));
}
await mkdir('dist/server',{recursive:true});
await mkdir('dist/.openai',{recursive:true});
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
await writeFile('dist/server/index.js',`const assets = new Map(${JSON.stringify([...assets])});\n`+await readFile('worker/index.js','utf8'));

await copyFile('worker/marcenpro-repair.mjs','dist/server/marcenpro-repair.mjs');

