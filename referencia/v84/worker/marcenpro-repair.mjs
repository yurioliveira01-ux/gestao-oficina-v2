const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLowerCase();
const unique=list=>list.length===1?list[0]:undefined;
function bySource(records,id){
 if(!id)return;
 return unique(records.filter(record=>[record.id,record.sourceId,record.sourceClientId].some(value=>
  typeof value==='string'&&(value===id||value.split(/[^a-z0-9]/i).includes(id)))));
}

export function reconcileMarcenPro(data,repair){
 const {clients,jobs,settings}=data.operations;
 if(settings.marcenProRepair20261125)return;
 const stats={adicionado:false,relinked:0,pending:0};
 const liveClients=clients.filter(c=>!c.deletedAt);
 const named=name=>name?unique(liveClients.filter(c=>normalize(c.name)===normalize(name))):undefined;
 const sourceClient=repair.adauto.client;
 const client=bySource(liveClients,sourceClient.sourceId)||named(sourceClient.name);
 if(!client)clients.push(sourceClient);
 const adauto=client||sourceClient;
 if(!client)liveClients.push(adauto);
 const projectSeed=repair.adauto.project;
 const matchingAdauto=data.projects.filter(p=>!p.deletedAt&&normalize(p.name)===normalize(projectSeed.name)
  &&(p.clientId===adauto.id||normalize(p.client)===normalize(adauto.name)));
 const existing=data.projects.find(p=>p.id===projectSeed.id)||unique(matchingAdauto);
 if(!existing){
  data.projects.push({...projectSeed,clientId:adauto.id,client:adauto.name});
  stats.adicionado=true;
 }else if(!existing.deletedAt&&!liveClients.some(c=>c.id===existing.clientId)){
  existing.clientId=adauto.id;
  existing.client=adauto.name;
 }
 const quote=existing||projectSeed;
 const job=repair.adauto.job;
 if(!quote.deletedAt&&!jobs.some(j=>j.quote===quote.id)){
  const importedJob=bySource(jobs,job.sourceId);
  if(!importedJob)jobs.push({...job,quote:quote.id});
  else if(!data.projects.some(p=>p.id===importedJob.quote&&!p.deletedAt))importedJob.quote=quote.id;
 }
 const links=new Map(repair.approved.map(record=>[record.id,record]));
 for(const project of data.projects){
  if(project.deletedAt||!['Aprovado','Parcialmente aprovado'].includes(project.status))continue;
  if(liveClients.some(c=>c.id===project.clientId))continue;
  const link=[project.sourceId,project.id].flatMap(id=>String(id??'').split(/[^a-z0-9]/i)).map(id=>links.get(id)).find(Boolean);
  const target=bySource(liveClients,link?.clientId)||bySource(liveClients,project.clientId)
   ||named(link?.name)||named(project.client);
  if(!target){stats.pending++;continue;}
  project.clientId=target.id;
  project.client=target.name;
  stats.relinked++;
 }
 settings.marcenProRepair20261125=stats;
 return stats;
}

export async function applyMarcenProRepair(db,scope,user,input,production){
 if(!input&&!production.length)return;
 const row=await db.prepare('SELECT revision, payload FROM workspace_snapshot WHERE id=?').bind(scope).first();
 if(!row)return;
 const data=JSON.parse(row.payload);
 const settings=data.operations.settings;
 const original=input&&!settings.marcenProRepair20261125?reconcileMarcenPro(data,JSON.parse(input)):null;
 const stats=production.length&&!settings.marcenProProduction20261125?reconcileProduction(data,production.flatMap(part=>JSON.parse(part))):null;
 if(!original&&!stats)return;
 const result=await db.prepare('UPDATE workspace_snapshot SET revision=revision+1, payload=?, updated_by=?, updated_at=? WHERE id=? AND revision=?')
  .bind(JSON.stringify(data),user.id,new Date().toISOString(),scope,row.revision).run();
 if(result.meta.changes===1)console.info('marcenpro-repair',JSON.stringify({original,production:stats}));
}

export function reconcileProduction(data,records){
 const {clients,jobs,settings}=data.operations;
 const stats={created:0,linked:0,finalized:0,pending:0};
 for(const record of records){
  const {client:seed,job:source,quote:quoteSeed}=record;
  const activeClients=clients.filter(c=>!c.deletedAt);
  let client=bySource(activeClients,seed.sourceId)||unique(activeClients.filter(c=>seed.name&&normalize(c.name)===normalize(seed.name)));
  if(!client&&seed.name&&!bySource(clients,seed.sourceId)&&!clients.some(c=>normalize(c.name)===normalize(seed.name))){
   client={...seed,id:seed.sourceId?'marcenpro-'+seed.sourceId:'marcenpro-client-'+source.id};
   clients.push(client);
  }
  const projects=data.projects.filter(p=>!p.deletedAt);
  let quote=bySource(projects,quoteSeed.sourceId);
  if(!quote&&client)quote=unique(projects.filter(p=>(p.clientId===client.id||normalize(p.client)===normalize(client.name))
   &&(!p.sourceId||!quoteSeed.sourceId||p.sourceId===quoteSeed.sourceId)
   &&normalize(p.name)===normalize(quoteSeed.name)));
  const sameJob=job=>(!job.sourceId||job.sourceId===source.id)&&normalize(job.name)===normalize(source.name)&&source.due&&job.due===source.due;
  let job=bySource(jobs,source.id)||(quote&&unique(jobs.filter(j=>j.quote===quote.id)))||unique(jobs.filter(sameJob));
  const jobQuote=job&&projects.find(p=>p.id===job.quote);
  if(!quote&&jobQuote&&(!jobQuote.clientId||jobQuote.clientId===client?.id||!activeClients.some(c=>c.id===jobQuote.clientId&&normalize(c.name)!=='cliente ausente na exportacao')))quote=jobQuote;
  if(!quote&&client&&Number.isFinite(quoteSeed.fixedPrice)&&quoteSeed.fixedPrice>0){
   const id='marcenpro-projeto-'+(quoteSeed.sourceId||source.id);
   if(!data.projects.some(p=>p.id===id)){
    quote={...quoteSeed,id,clientId:client.id,client:client.name,mode:'Valor definido',status:'Aprovado',approvedSale:quoteSeed.fixedPrice,
     items:[],payment:{tax:'',referral:0,seller:0,margin:0,discount:0,cardShare:0,cardRate:0,finance:0,installments:1,grace:30}};
    data.projects.push(quote);
   }
  }
  const current=quote&&clients.find(c=>!c.deletedAt&&c.id===quote.clientId);
  if(quote&&client&&(!current||normalize(current.name)==='cliente ausente na exportacao')){
   quote.clientId=client.id;quote.client=client.name;stats.linked++;
  }
  if(!job&&(quote||client||source.stage==='Concluído')){
   job={id:'marcenpro-'+source.id,name:source.name,stage:source.stage,due:source.due,startedOn:source.startedOn};
   jobs.push(job);stats.created++;
  }
  if(!job){stats.pending++;continue;}
  job.sourceId??=source.id;
  if(quote&&(!jobQuote||jobQuote===quote))job.quote=quote.id;
  if(client&&(!job.clientId||!activeClients.some(c=>c.id===job.clientId)))job.clientId=client.id;
  if(!client&&!current)stats.pending++;
  if(source.stage==='Concluído'){
   if(job.stage!=='Concluído')stats.finalized++;
   job.stage='Concluído';
   if(!job.completedOn&&source.completedOn)job.completedOn=source.completedOn;
   if(job.completedOn){job.completedDue??=job.due||source.due;job.completedTeam??=quote?.team||'';}
  }else if(source.observed&&job.stage!=='Concluído')job.stage=source.stage;
  job.due||=source.due;
  job.startedOn||=source.startedOn;
 }
 settings.marcenProProduction20261125=stats;
 return stats;
}
