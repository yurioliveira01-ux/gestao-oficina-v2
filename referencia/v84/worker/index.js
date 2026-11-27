import {applyMarcenProRepair} from './marcenpro-repair.mjs';
const MAX_BYTES = 900_000;
const scope = 'oficina';
const collections = ['clients','briefs','jobs','ledger','stock','moves','cut','nps'];
const mime = {html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',json:'application/json; charset=utf-8',md:'text/plain; charset=utf-8'};
const json=(payload,status=200)=>Response.json(payload,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function records(list){
 return Array.isArray(list)&&list.every(item=>object(item)&&typeof item.id==='string'&&item.id.length>0)
  &&new Set(list.map(item=>item.id)).size===list.length;
}
function valid(data){
 return object(data)&&records(data.projects)&&data.projects.every(p=>object(p.payment)&&records(p.items))
  &&object(data.operations)&&object(data.operations.settings)&&collections.every(k=>records(data.operations[k]));
}
function identity(headers){
 const id=headers.get('oai-authenticated-user-id');
 const email=headers.get('oai-authenticated-user-email');
 if(!id||!email)return null;
 let name=headers.get('oai-authenticated-user-full-name')||email;
 if(headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8'){
  try{name=decodeURIComponent(name);}catch{name=email;}
 }
 return {id,email,name};
}
function stockBalances(moves){
 const balances=new Map();
 for(const {stock,delta} of moves)if(typeof stock==='string'&&Number.isFinite(delta))balances.set(stock,(balances.get(stock)??0)+delta);
 return balances;
}
function applyChanges(original,changes){
 const data=structuredClone(original);
 for(const [key,change] of Object.entries(changes)){
  if(!object(change)||!Array.isArray(change.remove)||change.remove.some(id=>typeof id!=='string'))return;
  const removed=new Set(change.remove);
  if(key==='settings'){
   if(!object(change.set))return;
   const settings={...data.operations.settings};
   for(const id of removed)delete settings[id];
   data.operations.settings={...settings,...change.set};
   continue;
  }
  if((key!=='projects'&&!collections.includes(key))||!records(change.upsert))return;
  const target=key==='projects'?data:data.operations;
  const updated=new Map(target[key].map(record=>[record.id,record]));
  for(const id of removed)updated.delete(id);
  for(const record of change.upsert)updated.set(record.id,record);
  target[key]=[...updated.values()];
 }
 return data;
}
async function workspace(request,db,user,repair,production){
 if(request.method==='GET'){
  const since=new URL(request.url).searchParams.get('since');
  if(since!==null){
   const current=await db.prepare('SELECT revision FROM workspace_snapshot WHERE id=?').bind(scope).first();
   if(since===String(current?.revision??0))return new Response(null,{status:304,headers:{'Cache-Control':'no-store'}});
  }
  if(repair||production.length){
   try{await applyMarcenProRepair(db,scope,user,repair,production);}
   catch(error){console.error('marcenpro-repair-failed',error.message);}
  }
  const now=new Date().toISOString();
  const cutoff=new Date(Date.now()-5*60*1000).toISOString();
  const results=await db.batch([
   db.prepare('INSERT INTO workspace_members VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET email=excluded.email, display_name=excluded.display_name, last_seen=excluded.last_seen WHERE workspace_members.last_seen < ? OR workspace_members.email <> excluded.email OR workspace_members.display_name <> excluded.display_name').bind(user.id,user.email,user.name,now,cutoff),
   db.prepare('SELECT revision, payload, updated_at FROM workspace_snapshot WHERE id = ?').bind(scope),
   db.prepare('SELECT email, display_name, last_seen FROM workspace_members ORDER BY rowid DESC')
  ]);
  const row=results[1].results[0];
  return json({revision:row?.revision??0,data:row?JSON.parse(row.payload):null,updatedAt:row?.updated_at??null,members:results[2].results,me:{email:user.email,name:user.name}});
 }
 const patch=request.method==='PATCH';
 if(!patch&&request.method!=='PUT')return json({error:'Método inválido.'},405);
 const origin=request.headers.get('Origin');
 if((origin&&origin!==new URL(request.url).origin)||request.headers.get('Sec-Fetch-Site')==='cross-site')return json({error:'Origem inválida.'},403);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Formato inválido.'},415);
 if(Number(request.headers.get('Content-Length'))>MAX_BYTES)return json({error:'O volume de dados excede o limite da base compartilhada.'},413);
 const raw=await request.text();
 if(new TextEncoder().encode(raw).length>MAX_BYTES)return json({error:'O volume de dados excede o limite da base compartilhada.'},413);
 let body;
 try{body=JSON.parse(raw);}catch{return json({error:'JSON inválido.'},400);}
 if(!Number.isSafeInteger(body?.revision)||body.revision<0||(patch?!object(body.changes):!valid(body.data)))return json({error:'Dados do aplicativo inválidos.'},400);
 const previous=await db.prepare('SELECT revision,payload,updated_at FROM workspace_snapshot WHERE id=?').bind(scope).first();
 if(body.revision!==(previous?.revision??0))return json({error:'Outra pessoa alterou os dados. Atualize antes de salvar.'},409);
 const original=previous?JSON.parse(previous.payload):null;
 const data=patch&&original?applyChanges(original,body.changes):body.data;
 if(!valid(data))return json({error:'Dados do aplicativo inválidos.'},400);
 if(patch&&previous&&JSON.stringify(data)===previous.payload)return json({revision:previous.revision,updatedAt:previous.updated_at});
 const before=stockBalances(original?.operations.moves??[]);
 const after=stockBalances(data.operations.moves);
 for(const {id} of data.operations.stock){
  const balance=after.get(id)??0, oldBalance=before.get(id)??0;
  if(balance< -1e-8&&balance<oldBalance-1e-8)return json({error:'Saldo insuficiente após outra movimentação. Revise a saída antes de salvar.',stockId:id},422);
 }
 const now=new Date().toISOString(), payload=JSON.stringify(data);
 const result=body.revision===0
  ? await db.prepare('INSERT OR IGNORE INTO workspace_snapshot VALUES (?, 1, ?, ?, ?)').bind(scope,payload,user.id,now).run()
  : await db.prepare('UPDATE workspace_snapshot SET revision=revision+1, payload=?, updated_by=?, updated_at=? WHERE id=? AND revision=?').bind(payload,user.id,now,scope,body.revision).run();
 if(result.meta.changes!==1)return json({error:'Outra pessoa alterou os dados. Atualize antes de salvar.'},409);
 return json({revision:body.revision+1,updatedAt:now});
}
const MAX_ATTACHMENT_BYTES=50*1024*1024;
const documentExtension=/\.(pdf|jpe?g|png|webp|gif|heic|heif|avif|promob|prom)$/i;
const projectExtension=/\.(skp|zip)$/i;
async function briefingAttachment(request,env,briefId,fileId,category){
 if(!env.BUCKET)return json({error:'Armazenamento de anexos indisponível.'},503);
 const row=await env.DB.prepare('SELECT payload FROM workspace_snapshot WHERE id=?').bind(scope).first();
 const briefs=row?JSON.parse(row.payload).operations?.briefs:[];
 if(!briefs?.some(brief=>brief.id===briefId&&!brief.deletedAt))return json({error:'Briefing não encontrado na base compartilhada. Confira se ele já foi salvo.'},404);
 const isDetail=category==='details';
 const prefix=(isDetail?'project-details/':'briefings/')+briefId+'/';
 if(request.method==='GET'){
  if(fileId){
   const object=await env.BUCKET.get(prefix+fileId);
   if(!object)return json({error:'Anexo não encontrado.'},404);
   const filename=object.customMetadata?.name||'anexo';
   const encoded=encodeURIComponent(filename).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
   return new Response(object.body,{headers:{
    'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename=anexo; filename*=UTF-8''"+encoded,
    'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
   }});
  }
  const files=[];
  let cursor;
  do{
   const page=await env.BUCKET.list({prefix,cursor,limit:100,include:['customMetadata']});
   for(const item of page.objects){
    files.push({id:item.key.slice(prefix.length),name:item.customMetadata?.name||'Anexo',size:item.size,uploaded:item.uploaded});
   }
   cursor=page.truncated?page.cursor:undefined;
  }while(cursor);
  return json({files:files.sort((a,b)=>new Date(b.uploaded)-new Date(a.uploaded))});
 }
 if(request.method!=='POST'||fileId)return json({error:'Método inválido.'},405);
 const origin=request.headers.get('Origin');
 if((origin&&origin!==new URL(request.url).origin)||request.headers.get('Sec-Fetch-Site')==='cross-site')return json({error:'Origem inválida.'},403);
 let name;
 try{name=decodeURIComponent(request.headers.get('X-Attachment-Name')||'').trim();}catch{return json({error:'Nome do arquivo inválido.'},400);}
 if(!name||name.length>240||/[\u0000-\u001f\u007f/\\]/.test(name)||!(documentExtension.test(name)||(!isDetail&&projectExtension.test(name))))return json({error:isDetail?'Selecione PDF, imagem ou arquivo Promob.':'Selecione PDF, foto, SKP, arquivo Promob ou ZIP.'},415);
 if(Number(request.headers.get('Content-Length'))>MAX_ATTACHMENT_BYTES)return json({error:'O limite é de 50 MB por arquivo.'},413);
 const reader=request.body?.getReader();
 const chunks=[];
 let size=0;
 if(reader)for(;;){
  const {value,done}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>MAX_ATTACHMENT_BYTES){await reader.cancel();return json({error:'O limite é de 50 MB por arquivo.'},413);}
  chunks.push(value);
 }
 if(!size)return json({error:'O arquivo está vazio.'},400);
 const id=crypto.randomUUID();
 await env.BUCKET.put(prefix+id,new Blob(chunks),{customMetadata:{name}});
 return json({id,name,size},201);
}
export default {async fetch(request,env){
 const {pathname}=new URL(request.url);
 const attachment=/^\/api\/briefings\/([a-zA-Z0-9_-]{1,100})\/(attachments|details)(?:\/([a-f0-9-]{36}))?$/.exec(pathname);
 if(attachment||pathname==='/api/workspace'){
  const user=identity(request.headers);
  if(!user)return json({error:'Entre com uma conta autorizada.'},401);
  if(!env.DB)return json({error:'Banco compartilhado indisponível.'},503);
  try{return attachment?await briefingAttachment(request,env,attachment[1],attachment[3],attachment[2]):await workspace(request,env.DB,user,env.MARCENPRO_REPAIR_20261125,[env.MARCENPRO_PRODUCTION_PART_1,env.MARCENPRO_PRODUCTION_PART_2,env.MARCENPRO_PRODUCTION_PART_3,env.MARCENPRO_PRODUCTION_PART_4,env.MARCENPRO_PRODUCTION_PART_5].filter(Boolean));}
  catch(error){console.error('workspace',error.message);return json({error:'O banco compartilhado não respondeu.'},503);}
 }
 if(request.method!=='GET'&&request.method!=='HEAD')return new Response(null,{status:405});
 const file=pathname==='/'?'/index.html':pathname;
 const body=assets.get(file);
 if(body===undefined)return new Response('Não encontrado',{status:404});
 return new Response(request.method==='HEAD'?null:body,{headers:{
  'Content-Type':mime[file.split('.').at(-1)]||'text/plain',
  'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'
 }});
}};

