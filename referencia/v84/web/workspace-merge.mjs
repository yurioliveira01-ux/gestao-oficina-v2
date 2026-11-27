const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const collections=['clients','briefs','jobs','ledger','stock','moves','cut','nps'];

export function mergeWorkspace(base,local,remote,blockedStock=[]){
 if(!base||!local||!remote)return null;
 const review=[];
 function value(before,ours,theirs,collection,id,path=[]){
  if(same(ours,before)||same(ours,theirs))return theirs;
  const blocked=collection==='moves'&&blockedStock.some(stock=>[before,ours,theirs].some(move=>move?.stock===stock));
  if(same(theirs,before)&&!blocked)return ours;
  if(!blocked&&collection!=='moves'){
   if(collection==='projects'&&path.length===1&&path[0]==='items'&&[before,ours,theirs].every(Array.isArray)){
    return records(before,ours,theirs,collection,id,path);
   }
   if([before,ours,theirs].every(record=>record&&typeof record==='object'&&!Array.isArray(record))
    &&same(before.deletedAt,ours.deletedAt)&&same(before.deletedAt,theirs.deletedAt)){
    const keys=new Set([...Object.keys(before),...Object.keys(ours),...Object.keys(theirs)]);
    return Object.fromEntries([...keys].map(key=>[key,value(
     Object.hasOwn(before,key)?before[key]:undefined,Object.hasOwn(ours,key)?ours[key]:undefined,
     Object.hasOwn(theirs,key)?theirs[key]:undefined,collection,id,[...path,key]
    )]).filter(([,field])=>field!==undefined));
   }
  }
  review.push({collection,id,path,before,local:ours,shared:theirs});
  return theirs;
 }
 function records(before,ours,theirs,collection,parentId,path=[]){
  const index=items=>new Map(items.map(item=>[item.id,item]));
  const original=index(before),localRecords=index(ours),remoteRecords=index(theirs);
  const order=new Set([...remoteRecords.keys(),...localRecords.keys(),...original.keys()]);
  return [...order].map(id=>value(original.get(id),localRecords.get(id),remoteRecords.get(id),
   collection,parentId??id,parentId?[...path,id]:path)).filter(item=>item!==undefined);
 }
 const projects=records(base.projects,local.projects,remote.projects,'projects');
 const old=base.operations,ours=local.operations,theirs=remote.operations;
 const operations={...theirs,settings:value(old.settings,ours.settings,theirs.settings,'settings','settings')};
 for(const key of collections)operations[key]=records(old[key],ours[key],theirs[key],key);
 return {data:{projects,operations},review};
}

export function recoverLocalRecords(shared, copies){
 const clients=[...shared.operations.clients];
 const projects=[...shared.projects];
 const clientIds=new Set(clients.map(client=>client.id));
 const projectIds=new Set(projects.map(project=>project.id));
 for(const copy of copies){
  for(const client of copy?.operations?.clients??[]){
   if(!client?.id||!client.name?.trim()||client.deletedAt||clientIds.has(client.id))continue;
   clients.push(client);
   clientIds.add(client.id);
  }
  for(const project of copy?.projects??[]){
   if(!project?.id||project.deletedAt||projectIds.has(project.id))continue;
   if(!project.payment||!Array.isArray(project.items))continue;
   if(!project.name&&!project.client&&!project.clientId&&!project.items.length)continue;
   projects.push(project);
   projectIds.add(project.id);
  }
 }
 if(clients.length===shared.operations.clients.length&&projects.length===shared.projects.length)return shared;
 return {...shared,projects,operations:{...shared.operations,clients}};
}

export function workspaceChanges(base,next){
 const changes={};
 for(const key of ['projects',...collections]){
  const old=key==='projects'?base.projects:base.operations[key];
  const updated=key==='projects'?next.projects:next.operations[key];
  const indexed=new Map(old.map(record=>[record.id,record]));
  const updatedIds=new Set(updated.map(record=>record.id));
  const upsert=updated.filter(record=>!same(record,indexed.get(record.id)));
  const remove=old.filter(record=>!updatedIds.has(record.id)).map(record=>record.id);
  if(upsert.length||remove.length)changes[key]={upsert,remove};
 }
 const old=base.operations.settings, updated=next.operations.settings;
 const set=Object.fromEntries(Object.entries(updated).filter(([key,value])=>!same(value,old[key])));
 const remove=Object.keys(old).filter(key=>!Object.hasOwn(updated,key));
 if(Object.keys(set).length||remove.length)changes.settings={set,remove};
 return changes;
}

