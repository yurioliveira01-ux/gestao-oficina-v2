import {mergeWorkspace,recoverLocalRecords,workspaceChanges} from './workspace-merge.mjs?v=sync-delta';
const endpoint='/api/workspace';
const pendingKey='oficina-envio-pendente-v1';
const reviewKey='oficina-registros-para-revisao-v1';
const backupKey='oficina-antes-da-sincronizacao-v1';

export function sharedWorkspace({snapshot,apply,canRefresh,render,h,confirmAction}){
 let remote=null, pending=null, sending=false, reading=false, conflict=false, timer, startupCopy;
 let review=[], retryAt=0, failures=0;
 try{review=JSON.parse(localStorage.getItem(reviewKey))??[];}catch{/* no review copy */}
 let status='Conectando à base compartilhada…';
 try{pending=JSON.parse(localStorage.getItem(pendingKey));}catch{/* no pending copy */}

 function announce(message){
  status=message;
  document.querySelector('#saved').textContent=message;
  const panelStatus=document.querySelector('#workspace-status');
  if(panelStatus)panelStatus.textContent=message;
  const actions=document.querySelector('#workspace-actions');
  if(actions)actions.innerHTML=buttons();
 }
 function remember(next){
  pending=next;
  try{
   if(next)localStorage.setItem(pendingKey,JSON.stringify(next));
   else localStorage.removeItem(pendingKey);
  }catch{/* in-memory copy is still available for download */}
 }
 function keepForReview(entries){
  const next=[...review,...entries];
  try{localStorage.setItem(reviewKey,JSON.stringify(next));}
  catch{return false;}
  review=next;
  return true;
 }
 function separatePending(next,blockedStock=[]){
  const combined=mergeWorkspace(pending.base,pending.data,next.data,blockedStock);
  if(!combined||!canRefresh())return false;
  if(combined.review.length&&!keepForReview(combined.review))return false;
  conflict=false;
  remember({revision:next.revision,base:next.data,data:combined.data});
  apply(structuredClone(combined.data));
  render();
  return true;
 }
 function retrySoon(){
  if(timer)return;
  timer=setTimeout(()=>{timer=null;void send();},Math.max(450,retryAt-Date.now()));
 }
 function changed(){
  if(!remote&&!pending){
   remember({revision:0,base:startupCopy,data:structuredClone(snapshot())});
   announce('Alterações aguardando conexão com a base compartilhada…');
   return;
  }
  if(!remote?.revision&&!pending){announce('Dados neste navegador. Abra Usuários para compartilhar.');return;}
  remember({revision:pending?.revision??remote.revision,base:pending?pending.base:remote.data,data:structuredClone(snapshot())});
  if(conflict){announce('Há alterações simultâneas. Abra Usuários para revisar.');return;}
  announce('Salvando na base compartilhada…');
  retrySoon();
 }
 async function send(){
  if(!pending||sending||conflict||!remote)return;
  if(pending.revision!==remote.revision){void refresh();return;}
  if(reading){retrySoon();return;}
  if(retryAt>Date.now()){retrySoon();return;}
  sending=true;
  let stale=false;
  const sent=pending;
  try{
   const patch=sent.revision>0&&sent.base;
   const payload=patch?{revision:sent.revision,changes:workspaceChanges(sent.base,sent.data)}:{revision:sent.revision,data:sent.data};
   if(patch&&!Object.keys(payload.changes).length){
    remember(null);
    announce(review.length?'Base atualizada. Há registros separados para revisão em Usuários.':'Base compartilhada atualizada');
    return;
   }
   const response=await fetch(endpoint,{method:patch?'PATCH':'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
   const result=await response.json();
   if(response.status===409){
    stale=true;
    retryAt=Date.now()+Math.min(15000,500*2**Math.min(++failures,5))+Math.random()*500;
    announce('Conferindo alterações da equipe…');
    return;
   }
   if(response.status===422){
    if(result.stockId&&separatePending(remote,[result.stockId])){
     if(JSON.stringify(pending.data)===JSON.stringify(remote.data))remember(null);
     else retrySoon();
     announce(result.error+' A movimentação ficou em revisão.');
     return;
    }
    conflict=true;
    remember({...pending,rejection:result.error,blockedStock:result.stockId});
    announce(result.error+' Sua cópia local está em Usuários.');
    return;
   }
   if(!response.ok){
    if([400,413,415].includes(response.status)){
     conflict=true;
     remember({...pending,rejection:result.error});
     announce(result.error+' As alterações estão pendentes em Usuários.');
     return;
    }
    throw Error(result.error||'Falha ao gravar na base.');
   }
   failures=0;retryAt=0;
   remote={...remote,...result,data:sent.data};
   if(pending===sent){remember(null);announce(review.length?'Alterações sincronizadas. Há registros separados para revisão em Usuários.':'Salvo na base compartilhada');}
   else{remember({...pending,revision:result.revision,base:sent.data});retrySoon();}
  }catch(error){
   retryAt=Date.now()+Math.min(30000,1000*2**Math.min(++failures,5));
   announce('Envio pendente. O sistema vai tentar novamente. '+(error.message||''));
   retrySoon();
  }
  finally{sending=false;if(stale){void refresh(false,true);retrySoon();}}
 }
 function applyRemote(next){
  if(next.data){
   if(!remote?.revision){
    try{
     if(!localStorage.getItem(backupKey))localStorage.setItem(backupKey,JSON.stringify(snapshot()));
    }catch{/* the source was already saved locally */}
   }
   apply(structuredClone(next.data));
  }
  remote=next;
 }
 async function refresh(force=false,full=false){
  if(reading||sending)return false;
  reading=true;
  try{
   const revision=pending?.revision??remote?.revision;
   const url=force||full||!remote||revision===undefined?endpoint:endpoint+'?since='+revision;
   const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(20000)});
   if(response.status===304){
    if(pending?.blockedStock&&canRefresh()&&separatePending(remote,[pending.blockedStock]))retrySoon();
    else if(pending&&!conflict)retrySoon();
    return true;
   }
   const next=await response.json();
   if(!response.ok)throw Error(next.error);
   if(!remote&&!force&&next.data&&(!pending||pending.revision===0)){
    if(!canRefresh())return false;
    const local=pending?.data??startupCopy;
    const combined=pending?.base?mergeWorkspace(pending.base,local,next.data):null;
    if(combined?.review.length&&!keepForReview(combined.review))return false;
    if(pending&&!pending.base&&!keepForReview([{collection:'workspace',local}]))return false;
    const recovered=recoverLocalRecords(combined?.data??next.data,[local]);
    if(recovered!==next.data){
     remember({revision:next.revision,base:next.data,data:recovered});
     apply(structuredClone(recovered));
     render();
     announce('Enviando alterações locais para a equipe…');
    }else if(pending)remember(null);
   }
   if(pending&&!force){
    remote=next;
    if(pending.revision!==next.revision||pending.blockedStock){
     if(!canRefresh()){
      announce('Há alterações da equipe para combinar. Termine a edição para sincronizar.');
      return false;
     }
     if(!separatePending(next,pending.blockedStock?[pending.blockedStock]:[])){
      conflict=true;
      announce('Há registros que precisam de revisão. Sua cópia local está em Usuários.');
      return false;
     }
     if(JSON.stringify(pending.data)===JSON.stringify(next.data)){
      remember(null);
      announce('Base atualizada. Há registros separados para revisão em Usuários.');
      return true;
     }
     announce('Alterações combinadas. Salvando na base compartilhada…');
    }
    if(pending.rejection){
     conflict=true;
     announce(pending.rejection+' Sua cópia local está em Usuários.');
     return false;
    }
    conflict=false;
    retrySoon();
    return true;
   }
   if(force||next.revision!==remote?.revision){
    if(!force&&!canRefresh()){
     announce('Há uma versão da equipe disponível. Abra Usuários para atualizar.');
     return false;
    }
    applyRemote(next);
    render();
   }else{
    remote=next;
    if(document.querySelector('#workspace-status'))render();
   }
   announce(next.revision?'Base compartilhada atualizada':'Base pronta para receber os dados deste navegador');
   return true;
  }catch(error){announce('Base compartilhada indisponível. '+error.message);return false;}
  finally{reading=false;}
 }
 function buttons(){
  return [
   remote?.revision===0&&!pending?'<button data-sync="publish">Publicar dados deste navegador</button>':'',
   pending&&!conflict?'<button data-sync="retry">Tentar salvar agora</button>':'',
   pending?'<button class="secondary" data-sync="download">Baixar cópia local</button>':'',
   review.length?'<button class="secondary" data-sync="review">Baixar registros para revisão ('+review.length+')</button>':'',
   conflict?'<button class="secondary" data-sync="restore">Carregar versão da equipe</button>':'',
   '<button class="secondary" data-sync="refresh">Atualizar</button>'
  ].filter(Boolean).join(' ');
 }
 function panel(){
  const members=remote?.members??[];
  const rows=members.map(({email,display_name,last_seen})=>'<tr><td>'+h(display_name)+'</td><td>'+h(email)+'</td><td>'+h(new Date(last_seen).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))+'</td></tr>').join('');
  return '<section class="card"><h2>Base compartilhada</h2><p id="workspace-status" role="status">'+h(status)+'</p><p>Os usuários autorizados trabalham com os mesmos clientes, orçamentos, materiais e configurações. Para iniciar a base com seus cadastros existentes, publique os dados no navegador em que eles foram criados.</p><div id="workspace-actions">'+buttons()+'</div></section>'+
   '<section class="card"><h2>Pessoas que já acessaram</h2><p>Gerencie quem pode entrar nas configurações de compartilhamento do app. As pessoas aparecem nesta lista após o primeiro acesso.</p>'+
   (remote?.me?'<p>Sua conta: <strong>'+h(remote.me.email)+'</strong></p>':'')+
   (members.length?'<div class="scroll"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Último acesso</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<p>Nenhum acesso carregado.</p>')+'</section>';
 }
 async function action(name){
  if(name==='retry'){retryAt=0;await refresh();await send();return;}
  if(name==='refresh'){await refresh();return;}
  if(name==='review'){
   const url=URL.createObjectURL(new Blob([JSON.stringify(review,null,2)],{type:'application/json'}));
   const link=document.createElement('a');link.href=url;link.download='oficina-registros-para-revisao.json';link.click();
   setTimeout(()=>URL.revokeObjectURL(url),30000);
   return;
  }
  if(name==='download'){
   const data=pending?.data??snapshot();
   const url=URL.createObjectURL(new Blob([JSON.stringify({format:'oficina-v1',...data},null,2)],{type:'application/json'}));
   const link=document.createElement('a');
   link.href=url;link.download='backup-oficina-local.json';link.click();
   setTimeout(()=>URL.revokeObjectURL(url),30000);
   return;
  }
  if(name==='publish'&&remote?.revision===0&&!pending){
   remember({revision:0,data:structuredClone(snapshot())});
   await send();return;
  }
  if(name==='restore'&&conflict&&await confirmAction({title:'Carregar versão da equipe',message:'As alterações locais pendentes serão substituídas. Você pode baixar uma cópia local antes de continuar.',button:'Carregar versão da equipe'})){
   if(await refresh(true)){remember(null);conflict=false;announce('Base compartilhada atualizada');}
  }
 }
 function start(){
  startupCopy=structuredClone(snapshot());
  if(pending?.data){conflict=!!pending.rejection;apply(structuredClone(pending.data));render();}
  void refresh();
  window.addEventListener('focus',()=>void refresh());
  window.addEventListener('online',()=>{retryAt=0;void refresh();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();});
  setInterval(()=>{if(!document.hidden)void refresh();},3000);
 }
 return {start,changed,panel,action};
}

