import {inMonth,validMonth,teamMonthlyCosts} from './team-management.mjs';
import {approvedQuoteSale,completeCost,hasProjectApproval,materialLabels,projectFinances,stockMaterialCategory} from './project-finances.mjs?v=iluminacao-estoque';
import {reportMonths,monthlyFlow,teamPerformance,cashFlowForYear,deliveredProjectTotals} from './reporting.mjs?v=painel-caixa-equipes';
import {teams,defaultTeamDays,validTeamDays,validTeamEnd,approvedTeamRooms,isTeamService,isTeamWorkday,planTeamWork,quoteTeamEstimate} from './team-schedule.mjs?v=agenda-integrada';
import {newestFirst} from './creation-order.mjs';
import {deliveryDate,deliveryTerms,formatDay,projectDelivery,todayInBrazil,validDeliveryDays} from './delivery.mjs?v=aprovar-ambientes';
import {briefingFiles} from './briefing-files.mjs?v=promob-detalhamentos';
import {readStockCsv,mergeStock} from './stock-import.mjs';
import {paymentMethods} from './payment-mix.mjs';
import {normalizeName,quoteRooms} from './model.mjs?v=despesas-projeto';
const stages=['Planejamento e projeto','Compra de materiais','Medição técnica','Fabricação','Produção','Corte de peças','Montagem','Instalação','Concluído'];
const pipeline=['Novo contato','Em atendimento','Proposta enviada','Fechado','Perdido'];
const clientStage=client=>pipeline.includes(client.stage)?client.stage:pipeline[0];
export const sections=['Painel','Clientes','Briefings','Orçamentos','Detalhamentos','Produção','Estoque','Gestão de equipe','Financeiro','Pós-venda','Configurações','Usuários','Backup'];
const blank=()=>({clients:[],briefs:[],jobs:[],ledger:[],stock:[],moves:[],cut:[],nps:[],settings:{company:'Oficina Móveis Planejados',tax:'',referral:0,multiplier:3,margin:0,fixed:0,hours:0}});
export function cutPlan(pieces,width,height,gap,rotate){
 const areas=pieces.flatMap(p=>Array.from({length:p.qty},()=>({w:p.width,h:p.height,name:p.name}))).sort((a,b)=>b.w*b.h-a.w*a.h);
 const sheets=[],unfit=[];
 for(const item of areas){
  const options=rotate&&item.w!==item.h?[item,{...item,w:item.h,h:item.w}]:[item];
  const place=(sheet)=>{
   for(const row of sheet.rows){
    const part=options.find(p=>p.h<=row.h&&row.x+p.w<=width);
    if(part){sheet.parts.push({...part,x:row.x,y:row.y});row.x+=part.w+gap;return true;}
   }
   const y=sheet.rows.length?sheet.rows.at(-1).y+sheet.rows.at(-1).h+gap:0;
   const part=options.find(p=>p.w<=width&&p.h+y<=height);
   if(!part)return false;
   sheet.rows.push({x:part.w+gap,y,h:part.h});
   sheet.parts.push({...part,x:0,y});
   return true;
  };
  if(sheets.some(place))continue;
  const sheet={rows:[],parts:[]};
  if(place(sheet))sheets.push(sheet);else unfit.push(item.name);
 }
 return {sheets,unfit,used:sheets.reduce((sum,s)=>sum+s.parts.reduce((a,p)=>a+p.w*p.h,0),0)};
}
export function operations(api){
 const {h,money,card,metrics,breakdown,view}=api;
 const key='oficina-operacao-v1';
 let state;
 try{state={...blank(),...JSON.parse(localStorage.getItem(key))};}catch{state=blank();}
 const pricingKeys=['tax','referral','multiplier'];
 const activeClients=()=>state.clients.filter(c=>!c.deletedAt);
 let scope=null, seed={}, search='',marker='',selected='',feedback='',plan=null,cutOptions=state.settings.cutOptions||{width:2750,height:1850,gap:4,rotate:true};
 const id=()=>crypto.randomUUID();
 const persist=()=>{
  api.onChange();
  try{localStorage.setItem(key,JSON.stringify(state));return true;}catch{feedback='Armazenamento indisponível. Baixe um backup.';return false;}
 };
 const selectOptions=(values)=>values.map(v=>typeof v==='string'?[v,v]:v);
 const projectOptions=()=>api.projects().map(p=>[p.id,[p.name||'Orçamento sem nome',clientById(p.clientId)?.name||p.client,p.number?'#'+p.number:''].filter(Boolean).join(' · ')]);
 const clientOptions=()=>newestFirst(activeClients()).map(c=>[c.id,c.name]);
 const quoteField=['quote','Orçamento vinculado','select',0,projectOptions];
 const linked=['Produção','Financeiro','Estoque','Pós-venda'];
 const quoteTitle=p=>p.name||p.client||'Orçamento sem nome';
 const contextId=()=>scope?.id||briefingClient||'';
 const anyQuote=record=>api.allProjects().find(p=>p.id===record.quote)||api.allProjects().find(p=>p.briefing===record.id);
 const jobDue=job=>{
  const project=anyQuote(job);
  const dates=(project?.roomApprovals??[]).map(room=>deliveryDate(room.approvedOn,project.deliveryDays)).filter(Boolean);
  return dates.sort()[0]||projectDelivery(project)||job.due;
 };
 function transferProductionPlanning(job,project){
  if(!project)return;
  if(job.teamNotBefore&&!project.teamNotBefore)project.teamNotBefore=job.teamNotBefore;
  if(job.teamEndOn&&!project.teamEndOn)project.teamEndOn=job.teamEndOn;
  if(Number.isFinite(job.daysWorked)&&!Number.isFinite(project.actualFinances?.days))(project.actualFinances??={}).days=job.daysWorked;
  delete job.teamNotBefore;delete job.teamEndOn;delete job.daysWorked;
 }
 const withQuote=record=>{
  const quote=anyQuote(record);
  return quote&&!quote.deletedAt?quote:undefined;
 };
 const clientBriefings=clientId=>state.briefs.filter(record=>!record.deletedAt&&(record.client||anyQuote(record)?.clientId)===clientId);
 const visibleRecords=key=>state[key].filter(record=>!scope||withQuote(record)?.id===scope.id);
 function go(name,p=null,options={}){
  reset();scope=p;briefingClient=options.briefingClient||'';detailBrief=options.detailBrief||'';seed=options.seed||{};selected=options.selected||'';
  api.go(name,p);
 }
 function context(){
  return scope?card('Projeto vinculado',`<div class="bar"><strong>${h(quoteTitle(scope))}</strong><div>${action('open-quote','Voltar ao orçamento',scope)} ${api.inProductionCard?.()?'':'<button type="button" class="secondary" data-op="clear-scope">Ver todos os registros</button>'}</div></div>`):'';
 }
 function connections(p){
  const client=clientById(p.clientId), brief=state.briefs.find(b=>b.id===p.briefing);
  const job=state.jobs.find(b=>b.quote===p.id);
  const counts=[['Financeiro','ledger'],['Estoque','moves'],['Pós-venda','nps']];
  const entry=(label,detail,act)=>`<div class="connection"><div><strong>${label}</strong><div class="fine">${h(detail)}</div></div>${action(act,'Abrir '+label.toLowerCase(),p)}</div>`;
  return card('Acompanhar este orçamento',`<div class="connections">
    ${entry('Cliente',client?.name||p.client||'Selecione um cliente nos dados do projeto','quote-customer')}
    ${entry('Briefing',brief?.name||'Nenhum briefing vinculado','quote-brief')}
    ${entry('Produção',job?.stage||'Nenhum projeto vinculado','quote-production')}
    ${counts.map(([label,key])=>entry(label,state[key].filter(r=>r.quote===p.id).length+' registro(s)', 'scope-'+label)).join('')}
   </div>`);
 }
 const def={
  'Clientes':['clients','cliente',[['name','Nome','text',1],['document','CPF/CNPJ'],['birthDate','Data de nascimento','date'],['phone','Telefone'],['email','E-mail','email'],['cep','CEP'],['street','Rua'],['addressNumber','Número'],['neighborhood','Bairro'],['city','Cidade'],['state','Estado'],['stage','Etapa','select',0,()=>pipeline],['notes','Observações','textarea']]],
  'Briefings':['briefs','briefing',[['name','Projeto','text',1],['client','Cliente cadastrado','select',0,clientOptions],quoteField,['room','Ambientes'],['dimensions','Medidas'],['references','Links de fotos e referências','textarea'],['notes','Necessidades e acabamentos','textarea']]],
  'Produção':['jobs','projeto',[['name','Projeto','text',1],['quote','Orçamento vinculado','select',0,projectOptions],['stage','Etapa','select',0,()=>stages],['due','Prazo','date'],['startedOn','Data de início real','date'],['completedOn','Data da entrega (para projetos concluídos)','date'],['owner','Responsável'],['notes','Observações','textarea']]],
  'Financeiro':['ledger','lançamento',[['name','Descrição','text',1],['type','Tipo','select',0,()=>['Receita','Despesa']],['category','Categoria'],['amount','Valor (R$)','number',1],['date','Vencimento','date',1],['status','Situação','select',0,()=>['Pendente','Liquidado']],['settledOn','Data da liquidação','date'],['quote','Orçamento vinculado','select',0,projectOptions]]],
  'Estoque':['stock','material',[['name','Material','text',1],['category','Tipo de material','select',0,()=>[...new Set(['MDF','Fita de borda','Ferragens','Acessórios','Puxadores','Iluminação','Elétrica','Cola','Insumos','Outros',...state.stock.map(item=>item.category).filter(Boolean)])]],['supplier','Fornecedor'],['description','Descrição'],['unit','Unidade','text',1],['cost','Custo unitário (R$)','number'],['min','Estoque mínimo','number']]],
  'Plano de corte':['cut','peça',[['name','Peça','text',1],['width','Comprimento (mm)','number',1],['height','Largura (mm)','number',1],['qty','Quantidade','number',1],quoteField]],
  'Pós-venda':['nps','resposta',[['name','Cliente ou projeto','text',1],quoteField,['serviceType','Tipo de registro','select',0,()=>['Pesquisa de satisfação','Manutenção','Pós-venda']],['serviceTeam','Equipe responsável','select',0,()=>teams.map(team=>[team,team])],['serviceStatus','Situação do serviço','select',0,()=>['Pendente','Realizado']],['score','Nota de 0 a 10 (pesquisa)','number'],['date','Data','date'],['notes','Descrição ou comentário','textarea']]]
 };
 const ctrl=([k,label,type='text',required,opts],value='')=>{
  const choices=type==='select'?selectOptions(opts()):[];
  const archived=k==='quote'?api.allProjects().find(p=>p.id===value&&p.deletedAt)
   :k==='client'?state.clients.find(c=>c.id===value&&c.deletedAt):null;
  if(archived)choices.push([value,(archived.name||'Registro')+' (na lixeira)']);
  const input=type==='select'?'<select name="'+k+'">'+(opts().some(v=>Array.isArray(v))||!opts().length?'<option value="">Selecione</option>':'')+choices.map(([v,l])=>`<option value="${h(v)}" ${value===v?'selected':''}>${h(l)}</option>`).join('')+'</select>'
   :type==='textarea'?`<textarea name="${k}" rows="3">${h(value)}</textarea>`
   :`<input name="${k}" type="${type}" ${required?'required':''} ${type==='number'?`min="${['qty','width','height'].includes(k)?1:0}" ${k==='score'?'max="10"':k==='qty'?'max="500"':''} step="${['qty','score'].includes(k)?1:'any'}"`:''} value="${h(value)}" ${k==='cep'?'inputmode="numeric" autocomplete="postal-code" aria-describedby="cep-status"':''}>`;
  return `<label>${label}${input}${k==='cep'?'<small id="cep-status" role="status"></small>':''}</label>`;
 };
 const cepRequests=new WeakMap();
 async function lookupCep(input){
  const form=input.form;
  if(input.name!=='cep'||form?.dataset.opForm!=='Clientes')return;
  cepRequests.get(input)?.abort();
  const status=form.querySelector('#cep-status');
  const cep=input.value.replace(/[-\s]/g,'');
  status.textContent='';
  if(!/^\d{8}$/.test(cep))return;
  const controller=new AbortController();
  cepRequests.set(input,controller);
  const fields={street:'logradouro',neighborhood:'bairro',city:'localidade',state:'uf'};
  const previous=Object.keys(fields).map(name=>[name,form.elements[name].value]);
  const current=()=>input.isConnected&&cepRequests.get(input)===controller&&!controller.signal.aborted;
  status.textContent='Buscando endereço…';
  try{
   const response=await fetch('https://viacep.com.br/ws/'+cep+'/json/',{
    signal:AbortSignal.any([controller.signal,AbortSignal.timeout(6000)])
   });
   if(!response.ok)throw Error('Consulta indisponível');
   const data=await response.json();
   if(!current())return;
   if(data.erro){status.textContent='CEP não encontrado. Preencha o endereço manualmente.';return;}
   if(!Object.values(fields).some(key=>data[key]))throw Error('Endereço indisponível');
   let preserved=false;
   for(const [name,value] of previous){
    const field=form.elements[name];
    if(field.value!==value){preserved=true;continue;}
    field.value=data[fields[name]]??'';
   }
   status.textContent=preserved?'As alterações digitadas durante a consulta foram preservadas.'
    :data.logradouro?'Endereço preenchido. Informe o número.':'Cidade e estado preenchidos. Complete o endereço.';
  }catch{
   if(current())status.textContent='Não foi possível consultar o CEP. Preencha o endereço manualmente.';
  }
 }
 const noteDate=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
 function briefingRoomNotes(brief){
  const groups=new Map();
  for(const entry of newestFirst(brief.roomEntries??[],{date:'postedAt'})){
   const key=normalizeName(entry.room);
   if(!groups.has(key))groups.set(key,{name:entry.room,entries:[]});
   groups.get(key).entries.push(entry);
  }
  const rooms=[...new Set([...Array.from(groups.values(),group=>group.name),...((anyQuote(brief)?.rooms)??[])])];
  const history=Array.from(groups.values(),({name,entries})=>`<details class="brief-room-group" open><summary>${h(name)} · ${entries.length}</summary>
   <ul>${entries.map(entry=>`<li><time datetime="${h(entry.postedAt)}">${h(noteDate.format(new Date(entry.postedAt)))}</time><p style="white-space:pre-wrap;overflow-wrap:anywhere">${h(entry.text)}</p></li>`).join('')}</ul></details>`).join('');
  return card('Anotações por ambiente',`<form data-op-form="brief-room-note" data-id="${h(brief.id)}">
   <div class="fields"><label>Ambiente<input name="room" list="brief-room-names" maxlength="80" required placeholder="Ex. Cozinha"></label></div>
   <datalist id="brief-room-names">${rooms.map(name=>`<option value="${h(name)}"></option>`).join('')}</datalist>
   <label>Anotação<textarea name="text" rows="3" maxlength="4000" required></textarea></label>
   <div class="form-footer"><button type="submit">Registrar anotação</button></div>
  </form>${history||'<p class="fine">Nenhuma anotação registrada.</p>'}`);
 }
 function form(name){
  const [key,label,fields]=def[name];
  const existing=state[key].find(r=>r.id===selected);
  const item=existing?{...existing,quote:existing.quote||anyQuote(existing)?.id}:{quote:scope?.id,client:briefingClient||undefined,...seed};
  if(name==='Pós-venda'&&item.quote&&!item.serviceTeam)item.serviceTeam=anyQuote(item)?.team||'';
  if(name==='Clientes'&&existing?.sourceId&&existing.cep===undefined){
   item.cep=String(existing.address??'').match(/(?:^|,\s*)([0-9]{5}-?[0-9]{3})\s*$/)?.[1]??'';
  }
  const projectFields=name==='Produção'&&!withQuote(item)?[
   ['teamNotBefore','Data de início prevista','date'],['teamEndOn','Data de término prevista','date'],['daysWorked','Dias trabalhados','number']
  ]:[];
  const legacy=name==='Clientes'?(item.previousAddress??(item.street===undefined?item.address:'')):'';
  return card(item.id?'Editar '+label:'Novo '+label,`<form data-op-form="${name}" data-record="${h(item.id||'')}">${legacy?`<p class="fine">Endereço anterior: ${h(legacy)}</p>`: ''}<div class="fields">${[...fields,...projectFields].map(f=>f[0]==='quote'&&scope&&name!=='Produção'&&api.inProductionCard?.()
   ?'<input type="hidden" name="quote" value="'+h(scope.id)+'">':name==='Produção'&&f[0]==='due'&&projectDelivery(anyQuote(item))
   ?'<label>Previsão pelo orçamento<input readonly value="'+formatDay(jobDue(item))+'"></label>':ctrl(f,item[f[0]])).join('')}</div><div class="form-footer"><button type="submit">Salvar ${label}</button>${item.id?'<button type="button" class="secondary" data-op="cancel">Cancelar</button>':''}</div></form>`+(name==='Briefings'&&existing?briefingFiles(existing.id,h):''))+(name==='Briefings'&&existing?briefingRoomNotes(existing):'');
 }
 const action=(act,label,item)=>`<button type="button" class="secondary" data-op="${act}" data-id="${h(item.id)}">${label}</button>`;
 const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
 const stockCatalog=()=>{
  const quantities=new Map();
  for(const {stock,delta} of state.moves)quantities.set(stock,(quantities.get(stock)??0)+delta);
  return newestFirst(state.stock).map(item=>({...item,quantity:quantities.get(item.id)??0}));
 };
 const stockItem=id=>state.stock.find(item=>item.id===id);
 const stockSeed=item=>({name:item.name,unit:item.unit,cost:item.cost,stockId:item.id,description:item.description,category:item.category,materialCategory:stockMaterialCategory(item)});
 const stockQty=item=>state.moves.filter(x=>x.stock===item.id).reduce((sum,x)=>sum+x.delta,0);
 const formatQty=value=>value.toLocaleString('pt-BR',{maximumFractionDigits:9});
 const movementAmount=move=>(move.delta>0?'+':'')+formatQty(move.delta);
 const detail=(name,item)=>{
  switch(name){
   case 'Clientes':return [item.stage,item.phone,item.email].filter(Boolean).join(' · ');
   case 'Briefings':return [state.clients.find(c=>c.id===item.client)?.name,item.room,item.dimensions].filter(Boolean).join(' · ');
   case 'Produção':return [item.stage,anyQuote(item)?.team?('Equipe '+anyQuote(item).team):'',item.startedOn?'Início '+formatDay(item.startedOn):'',item.completedOn?'Entrega '+formatDay(item.completedOn):formatDay(jobDue(item)),anyQuote(item)?.roomApprovals?.length?('Ambientes aprovados: '+anyQuote(item).roomApprovals.map(room=>room.name).join(', ')):'',jobDue(item)&&jobDue(item)<today()&&item.stage!=='Concluído'?'Atrasado':'',item.owner].filter(Boolean).join(' · ');
   case 'Financeiro':return [item.type,money(item.amount),item.status,item.date,item.category].filter(Boolean).join(' · ');
   case 'Estoque':return [materialLabels[stockMaterialCategory(item)],item.supplier,item.description,money(item.cost),formatQty(stockQty(item))+' '+item.unit,stockQty(item)<=item.min?'Estoque baixo':''].filter(Boolean).join(' · ');
   case 'Plano de corte':return `${item.qty} × ${item.width} × ${item.height} mm`;
   default:return [item.serviceType,Number.isFinite(item.score)?item.score+'/10':'',item.serviceTeam,item.serviceStatus,item.date,item.notes].filter(Boolean).join(' · ');
  }
 };
 function productionClientName(job){
  const quote=withQuote(job);
  return (quote&&clientName(quote))||clientById(job.clientId)?.name||'Cliente não vinculado';
 }
 function productionStage(job){
  return `<label>Status do projeto<select aria-label="Status de ${h(productionClientName(job))}" data-production-stage="${h(job.id)}">
   ${!stages.includes(job.stage)?`<option value="" selected disabled>${h(job.stage||'Selecione')}</option>`:''}
   ${stages.map(stage=>`<option ${stage===job.stage?'selected':''}>${h(stage)}</option>`).join('')}
  </select></label>`;
 }
 const stageTone=stage=>{
  if(stage==='Concluído')return 'complete';
  if(stage==='Instalação'||stage==='Montagem')return 'assembly';
  if(['Produção','Fabricação','Corte de peças'].includes(stage))return 'work';
  return 'planning';
 };
 function productionCards(jobs){
  if(!jobs.length)return '<p class="fine">Nenhum projeto encontrado.</p>';
  return `<div class="production-cards">${jobs.map(job=>`<article class="card production-card" data-tone="${stageTone(job.stage)}"><h3>${h(productionClientName(job))}</h3>
   <div class="production-project-name">${h(job.name||withQuote(job)?.name||'Projeto')}</div>
   <p class="fine">${h(detail('Produção',job))}</p>${productionStage(job)}
   <div class="form-footer">${action('open-production-card','Abrir projeto',job)} ${action('remove','Excluir',job)}</div></article>`).join('')}</div>`;
 }
 let productionView='active';
 function productionRecords(jobs){
  if(productionView!=='completed')return productionCards(jobs);
  const groups=new Map();
  for(const job of newestFirst(jobs,{date:'completedOn'})){
   const month=validTeamEnd(job.completedOn)?job.completedOn.slice(0,7):'';
   if(!groups.has(month))groups.set(month,[]);
   groups.get(month).push(job);
  }
  const formatter=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'});
  return groups.size?[...groups].map(([month,records])=>
   card(month?h(formatter.format(new Date(month+'-01T00:00:00Z'))):'Sem data de conclusão',productionCards(records))).join('')
   :'<p class="fine">Nenhum projeto concluído encontrado.</p>';
 }
 function productionNavigation(){
  const jobs=visibleRecords('jobs');
  const completed=jobs.filter(job=>job.stage==='Concluído').length;
  return `<div class="bar"><button type="button" class="secondary" data-op="production-view" data-view="active" aria-pressed="${productionView==='active'}">Em andamento (${jobs.length-completed})</button>
   <button type="button" class="secondary" data-op="production-view" data-view="completed" aria-pressed="${productionView==='completed'}">Projetos finalizados (${completed})</button></div>`;
 }
 const productionJob=id=>state.jobs.find(job=>job.id===id);
 function productionForm(id){
  const job=productionJob(id);
  if(!job)return '';
  selected=id;
  return form('Produção');
 }
 const updateProductionScope=project=>{
  if(scope?.id!==project?.id)scope=project;
 };
 function showProductionSection(name,project){
  reset();
  scope=project;
  if(!project)return;
  if(name==='Clientes'){selected=project.clientId||'';seed={name:project.client||''};}
  if(name==='Briefings'){selected=project.briefing||'';seed={name:quoteTitle(project),client:project.clientId||''};}
  if(name==='Detalhamentos')detailBrief=project.briefing||'';
  if(name==='Pós-venda')seed={name:clientName(project)||quoteTitle(project),date:today()};
 }
 function list(name,items){
  if(name==='Produção')return productionRecords(items);
  if(!items.length)return '<p class="fine">Nenhum registro encontrado.</p>';
  return `<div class="scroll"><table><tbody>${items.map(item=>`<tr><td><strong>${h(item.name)}</strong><br><span class="fine">${h(detail(name,item))}${anyQuote(item)?.deletedAt?' · Orçamento na lixeira':''}</span></td><td class="op-actions">${name==='Produção'?productionStage(item):''} ${action('edit','Editar',item)} ${name==='Clientes'?action('client-quote','Novo orçamento',item)+' '+action('client-quotes','Ver orçamentos',item):''} ${name==='Briefings'?action('brief-files','Anexos',item)+' '+action('project-details','Detalhamentos',item):''} ${name==='Briefings'&&!anyQuote(item)?action('convert','Criar orçamento',item):''} ${withQuote(item)?action('open-quote','Abrir orçamento',withQuote(item)):''} ${name==='Financeiro'&&item.status==='Pendente'?action('settle','Liquidar',item):''} ${name==='Estoque'?action('stock-out','Dar baixa',item)+' '+action('movement','Movimentar',item)+(scope?' '+action('stock-use','Lançar no orçamento',item):''):''} ${name==='Clientes'?deleteButton('client',item):action('remove','Excluir',item)}</td></tr>`).join('')}</tbody></table></div>`;
 }
 function clientRecords(){
  const clients=filtered('Clientes');
  if(clientsView==='list')return list('Clientes',clients);
  return `<div class="client-board" aria-label="Quadro de atendimento">${pipeline.map((stage,index)=>{
   const entries=clients.filter(client=>clientStage(client)===stage);
   return `<section class="client-lane client-lane-${index}"><h3>${stage}<span aria-label="${entries.length} clientes">${entries.length}</span></h3>
    ${entries.length?entries.map(client=>`<article class="client-card">
     <strong>${h(client.name)}</strong>
     ${client.phone?`<small>${h(client.phone)}</small>`:''}
     <label>Etapa<select data-client-stage="${h(client.id)}" aria-label="Etapa de ${h(client.name)}">${pipeline.map(value=>`<option ${value===stage?'selected':''}>${value}</option>`).join('')}</select></label>
     <div class="client-card-actions">${action('edit','Editar',client)} ${action('client-quotes','Orçamentos',client)} ${action('client-briefings','Briefing e anexos',client)}</div>
    </article>`).join(''):'<p class="fine">Nenhum cliente nesta etapa.</p>'}
   </section>`;
  }).join('')}</div>`;
 }
 function filters(name){
  const opts=name==='Clientes'?pipeline:name==='Produção'?(productionView==='completed'?null:[...stages.filter(stage=>stage!=='Concluído'),'Atrasados']):name==='Financeiro'?['Receita','Despesa','Pendente','Liquidado']:name==='Estoque'?['Estoque baixo',materialLabels.mdfFita,materialLabels.ferragens]:null;
  return `<div class="fields"><label>Buscar<input id="op-search" type="search" value="${h(search)}"></label>${opts?`<label>Filtrar<select id="op-marker"><option value="">Todos</option>${opts.map(v=>`<option ${marker===v?'selected':''}>${v}</option>`).join('')}</select></label>`:''}</div>`;
 }
 function filtered(name){
  const source=name==='Clientes'?activeClients().filter(c=>!scope||c.id===scope.clientId)
   :name==='Briefings'&&briefingClient?clientBriefings(briefingClient):name==='Estoque'?state.stock:visibleRecords(def[name][0]);
  return newestFirst(source).filter(item=>!item.deletedAt&&(name!=='Produção'||(item.stage==='Concluído')===(productionView==='completed'))&&[name==='Produção'?productionClientName(item):'',name==='Estoque'?materialLabels[stockMaterialCategory(item)]:'',...Object.entries(item).filter(([key])=>key!=='createdAt').map(([,value])=>value)].join(' ').toLowerCase().includes(search.toLowerCase()) && (!marker ||
   (name==='Clientes'?clientStage(item):item.stage)===marker||item.type===marker||item.status===marker||
   marker==='Atrasados'&&jobDue(item)&&jobDue(item)<today()&&item.stage!=='Concluído'||
   name==='Estoque'&&(marker===materialLabels[stockMaterialCategory(item)]||marker==='Estoque baixo'&&stockQty(item)<=item.min)));
 }
 const total=(items,type,status)=>items.filter(x=>x.type===type&&(!status||x.status===status)).reduce((sum,x)=>sum+x.amount,0);
 function finance(){
  const all=filtered('Financeiro');
  const cash=visibleRecords('ledger');
  const income=total(cash,'Receita','Liquidado'), out=total(cash,'Despesa','Liquidado');
  const incoming=total(cash,'Receita','Pendente'), bills=total(cash,'Despesa','Pendente');
  const groups=new Map();
  for(const x of cash.filter(x=>x.status==='Liquidado')){
   const label=x.type+' · '+(x.category||'Sem categoria');
   groups.set(label,(groups.get(label)||0)+x.amount);
  }
  return card('Fluxo de caixa',metrics([['Saldo realizado',money(income-out)],['A receber',money(incoming)],['A pagar',money(bills)]]))+
   card('Resultado simplificado',breakdown([['Receitas liquidadas',money(income)],['Despesas liquidadas',money(out)],['Saldo projetado',money(income-out+incoming-bills)],...[...groups].map(([label,v])=>[h(label),money(v)])]))+
   card('Contas a pagar e receber',filters('Financeiro')+`<div id="op-list">${list('Financeiro',all)}</div>`);
 }
 const stockProjects=()=>{
  const jobs=newestFirst(state.jobs.filter(job=>!job.deletedAt&&job.stage!=='Concluído'));
  const linked=new Set(jobs.map(job=>withQuote(job)?.id).filter(Boolean));
  return [
   ...jobs.map(job=>['job:'+job.id,'Produção · '+job.name+' · '+productionClientName(job)]),
   ...projectOptions().filter(([id])=>!linked.has(id)).map(([id,label])=>['quote:'+id,label])
  ];
 };
 function updateMovementFields(form){
  const outgoing=form.elements.direction.value==='Saída';
  const project=outgoing&&form.elements.usage.value==='Para projeto';
  for(const [key,visible] of [['usage',outgoing],['team',outgoing],['destination',project],['reason',!outgoing]]){
   const field=form.elements[key];
   field.closest('label').hidden=!visible;
   field.disabled=!visible;
  }
  form.elements.destination.required=project;
 }
 function movement(item){
  const {stockOut}=item;
  const linkedJob=scope&&state.jobs.find(job=>job.quote===scope.id&&!job.deletedAt&&job.stage!=='Concluído');
  const destination=linkedJob?'job:'+linkedJob.id:scope?'quote:'+scope.id:'';
  const outgoing=Boolean(stockOut||destination);
  const operation=stockOut?'<input type="hidden" name="direction" value="Saída">':ctrl(['direction','Operação','select',0,()=>['Entrada','Saída']],outgoing?'Saída':'Entrada');
  return card((stockOut?'Dar baixa · ':'Movimentar · ')+h(item.name),`<p>Saldo atual: <strong>${h(formatQty(stockQty(item))+' '+item.unit)}</strong></p>
   <form data-op-form="movement" data-id="${h(item.id)}"><div class="fields">${operation}
    <label>Quantidade (${h(item.unit)})<input name="qty" type="number" required min="0.000000001" step="any" inputmode="decimal"></label>
    ${ctrl(['usage','Motivo','select',0,()=>['Uso geral','Para projeto']],destination?'Para projeto':'Uso geral')}
    ${ctrl(['team','Equipe (opcional)','select',0,()=>teams.map(team=>[team,team])])}
    ${ctrl(['destination','Projeto','select',0,stockProjects],destination)}
    ${ctrl(['reason','Motivo da entrada'])}</div>
   <div class="form-footer"><button type="submit">${stockOut?'Confirmar baixa':'Registrar movimentação'}</button><button type="button" class="secondary" data-op="cancel">Fechar</button></div></form>`+
   breakdown(newestFirst(state.moves.filter(x=>x.stock===item.id)).map(x=>[h([x.date,x.reason||'Movimentação',movementProject(x)].filter(Boolean).join(' · ')),movementAmount(x)])));
 }
 function movementProject(move){
  const quote=anyQuote(move);
  const project=state.jobs.find(job=>job.id===move.job)?.name||move.projectName||(quote?quoteTitle(quote):'');
  return [project,move.team?'Equipe · '+move.team:''].filter(Boolean).join(' · ');
 }
 function saveCutOptions(form){
  if(!form.reportValidity())return false;
  const f=new FormData(form);
  const next={width:Number(f.get('width')),height:Number(f.get('height')),gap:Number(f.get('gap')),rotate:f.has('rotate')};
  if(next.gap>=Math.min(next.width,next.height)){
   feedback='Informe medidas válidas para chapa e serra.';show();return false;
  }
  cutOptions=next;plan=null;state.settings.cutOptions=next;
  return persist();
 }
 function cutting(){
  const opts=cutOptions;
  const visual=plan?card('Resultado do plano',`<p>${plan.sheets.length} chapa(s) · ${plan.sheets.length?(100*plan.used/(plan.sheets.length*opts.width*opts.height)).toFixed(1):0}% de aproveitamento</p>${plan.unfit.length?`<p class="alert">Peças que não cabem: ${h(plan.unfit.join(', '))}</p>`:''}<div class="cut-grid">${plan.sheets.map((s,i)=>`<figure><svg viewBox="0 0 ${opts.width} ${opts.height}" role="img" aria-label="Chapa ${i+1}">${s.parts.map((p,j)=>`<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="${['#a8c9b3','#ead1aa','#d3e2e6'][j%3]}" stroke="#225548" stroke-width="3"><title>${h(p.name)} · ${p.w} × ${p.h} mm</title></rect>`).join('')}</svg><figcaption>Chapa ${i+1} · ${s.parts.length} peças</figcaption></figure>`).join('')}</div>`):'';
  return card('Chapa e corte',`<form data-op-form="plan"><div class="fields">${ctrl(['width','Comprimento (mm)','number',1],opts.width)}${ctrl(['height','Largura (mm)','number',1],opts.height)}${ctrl(['gap','Espessura da serra (mm)','number',1],opts.gap)}<label><input type="checkbox" name="rotate" ${opts.rotate?'checked':''}> Permitir rotação</label></div><p class="fine">Distribuição em faixas. Use chapas e peças do mesmo material e desative a rotação quando o veio exigir.</p><button>Gerar plano</button></form>`)+visual;
 }
 function nps(){
  const responses=visibleRecords('nps').filter(record=>Number.isFinite(record.score));
  const n=responses.length;
  const promoters=responses.filter(x=>x.score>=9).length;
  const detractors=responses.filter(x=>x.score<=6).length;
  return card('Satisfação dos clientes',metrics([['NPS',n?Math.round(100*(promoters-detractors)/n):'—'],['Respostas',n],['Promotores',promoters]]));
 }
 const statuses=['Rascunho','Enviado','Aprovado','Recusado'];
 const archivedClient=id=>state.clients.find(client=>client.id===id);
 const clientById=id=>activeClients().find(client=>client.id===id);
 const clientName=p=>archivedClient(p.clientId)?.name||p.client||'';
 const clientPicker=p=>`<label for="quote-client">Vincular cliente cadastrado<select id="quote-client"><option value="">Selecione</option>${newestFirst(activeClients()).map(c=>`<option value="${h(c.id)}" ${p.clientId===c.id?'selected':''}>${h(c.name)}</option>`).join('')}</select></label>`;
 let approvalEditor='';
 function approvedTotal(project,quoteSale){
  const saved=approvedQuoteSale(project);
  if(saved!==undefined||project.status!=='Aprovado')return saved;
  if(Number.isFinite(quoteSale))return quoteSale;
  // An unfinished extra expense does not belong in the recovered sale price.
  const items=project.items.filter(item=>item.kind!=='Despesas'||completeCost(item));
  const recovered=api.result({...project,items},{allowMissingLabels:true});
  return recovered.error?undefined:recovered.sale;
 }
 function approvalDetails(project){
  if(!project.roomApprovals?.length)return '';
  return breakdown(project.roomApprovals.map(room=>{
   const due=deliveryDate(room.approvedOn,project.deliveryDays);
   const label=[room.name,'Aprovado em '+formatDay(room.approvedOn),due?'Entrega prevista '+formatDay(due):''].filter(Boolean).join(' · ');
   return [h(label),money(room.sale)];
  }));
 }
 function roomApprovalForm(project,rooms){
  const keys=new Set(project.roomApprovals?.map(room=>room.key)??(project.status==='Aprovado'?rooms.map(room=>room.key):[]));
  return `<form data-op-form="approve-rooms" data-id="${h(project.id)}">
   <fieldset><legend>Ambientes aprovados pelo cliente</legend>
   ${rooms.map((room,index)=>`<label><input type="checkbox" name="approvedRoom-${index}" value="${h(room.key)}" ${keys.has(room.key)?'checked':''}> ${h(room.name)} · ${money(room.sale)}</label>`).join('')}
   </fieldset><div class="form-footer"><button type="submit">Salvar aprovação</button>
   ${action('close-approval','Cancelar',project)}</div></form>`;
 }
 function quotes(){
  const groups=new Map();
  for(const p of api.projects()){
   const name=clientName(p), matching=activeClients().filter(c=>normalizeName(c.name)===normalizeName(name));
   const client=archivedClient(p.clientId)||(!p.clientId&&matching.length===1?matching[0]:null);
   const key=client?'id:'+client.id:'name:'+normalizeName(name);
   if(!groups.has(key))groups.set(key,{name:name||'Sem cliente',projects:[]});
   groups.get(key).projects.push(p);
  }
  const visible=[...groups.values()].filter(group=>
   normalizeName([group.name,...group.projects.flatMap(p=>[p.name,p.number,...quoteRooms(p).map(r=>r.name)])].join(' ')).includes(normalizeName(search)));
  if(!visible.length)return '<p class="fine">Nenhum orçamento encontrado.</p>';
  return visible.map(group=>`<section class="client-quotes"><h3>${h(group.name)}</h3>${group.projects.map(p=>{
   const q=api.result(p);
   const rooms=quoteRooms(p,q.sale,q.roomPricing);
   const approvalCount=p.roomApprovals?.length??0;
   const displayStatus=approvalCount&&approvalCount<rooms.length?'Parcialmente aprovado':p.status||'Rascunho';
   return `<article class="client-quote"><div class="bar"><strong>${h(p.name||'Orçamento sem título')}${p.number?' · #'+h(p.number):''}</strong><select aria-label="Status do orçamento" data-qstatus="${h(p.id)}" ${approvalCount?'disabled':''}>${displayStatus==='Parcialmente aprovado'?'<option selected>Parcialmente aprovado</option>':''}${statuses.map(s=>`<option ${s===displayStatus?'selected':''}>${s}</option>`).join('')}</select></div>
   ${p.team?'<p class="fine">Equipe: '+h(p.team)+'</p>':''}
   ${deliveryTerms(p)?'<p class="fine">Prazo de entrega: '+h(deliveryTerms(p))+'</p>':''}
   ${projectDelivery(p)?'<p class="fine">Previsão de entrega: '+h(formatDay(projectDelivery(p)))+'</p>':''}
   ${rooms.length?breakdown(rooms.map(r=>[h(r.name+(approvalCount?(p.roomApprovals.some(room=>room.key===r.key)?' · Aprovado':' · Pendente') : '')),money(r.sale)])):'<p class="fine">Nenhum ambiente informado.</p>'}
   ${approvalCount||p.status==='Aprovado'?`<p><strong>Total aprovado · ${money(approvedTotal(p,q.sale))}</strong></p>`+approvalDetails(p):''}
   ${approvalEditor===p.id?roomApprovalForm(p,rooms):''}
   <div class="bar quote-actions"><strong>Total do orçamento · ${money(q.sale)}</strong><div>${action('approve-rooms',approvalCount?'Editar aprovação':'Aprovar ambientes',p)} ${action('room-editor','Editar ambientes',p)} ${action('open-quote','Resumo',p)} ${hasProjectApproval(p)?action('financial-summary','Resumo financeiro',p):''} ${action('proposal','Baixar PDF',p)} ${action('job','Produção',p)} ${deleteButton('quote',p)}</div></div></article>`;
  }).join('')}</section>`).join('');
 }
 function maxInstallmentsLabel(line){
  if(line.method==='santander')return ` · ${line.installments}× · carência de ${line.grace} dias`;
  if(line.installments<2)return '';
  const total=Math.round(line.amount*100);
  const installment=Math.floor(total/line.installments);
  const extra=total%line.installments;
  if(!extra)return ` · ${line.installments}× de ${money(installment/100)}`;
  return ` · ${line.installments-extra}× de ${money(installment/100)} + ${extra}× de ${money((installment+1)/100)}`;
 }
 function buildProposal(p,q){
  const rooms=quoteRooms(p,q.sale,q.roomPricing);
  if(rooms.some(room=>!Number.isFinite(room.sale))){
   throw new Error('Lance custos nos ambientes para detalhar os valores antes de baixar o PDF.');
  }
  const client=archivedClient(p.clientId);
  const date=new Intl.DateTimeFormat('pt-BR',{dateStyle:'long',timeZone:'America/Sao_Paulo'}).format(new Date());
  const payment=p.payment;
  const conditions=q.paymentParts?.filter(line=>line.amount>0).map(line=>{
   const installments=maxInstallmentsLabel(line);
   return paymentMethods[line.method]+installments+' · '+money(line.amount);
  })??[];
  if(!q.paymentParts&&payment.cardShare>0){
   conditions.push(payment.method==='debito'?'Cartão de débito':`Cartão de crédito · ${payment.cardInstallments||1}×`);
  }
  if(!q.paymentParts&&payment.finance>0)conditions.push(`Boleto Santander · ${payment.installments}× · carência de ${payment.grace} dias`);
  if(!q.paymentParts&&payment.cardShare+payment.finance<100)conditions.push(conditions.length?'Saldo à vista / Pix':'À vista / Pix');
  const document={
   company:state.settings.company,
   project:p.name||'Móveis planejados',
   description:typeof p.description==='string'?p.description.trim():'',
   details:[['Cliente',clientName(p)],['Contato',client?.phone],['Proposta',p.number?'#'+p.number:''],['Data',date],['Validade',p.validity],['Prazo de entrega',deliveryTerms(p)],['Previsão de entrega',formatDay(projectDelivery(p))],['Forma de pagamento',conditions.join(' + ')]],
   rooms:rooms.map(room=>({name:room.key===''?'Itens gerais':room.name,sale:room.sale})),
   total:q.sale
  };
  const reference=String(p.number||'oficina').replace(/[^a-z0-9-]/gi,'-').slice(0,60)||'oficina';
  return {filename:'proposta-'+reference+'.pdf',document};
 }
 function deleteButton(type,record){
  const label=type==='client'?'cliente':'orçamento';
  return `<button type="button" class="secondary danger" data-op="trash-${type}" data-id="${h(record.id)}" aria-label="Excluir ${label}">Excluir</button>`;
 }
 function trash(type){
  const records=newestFirst((type==='client'?state.clients:api.allProjects()).filter(r=>r.deletedAt),{legacyNewestFirst:type==='quote'});
  const label=type==='client'?'clientes':'orçamentos';
  if(!records.length)return '';
  return card('Lixeira de '+label,`<div class="trash-list">${records.map(r=>`<div class="bar"><span>${h(r.name||r.client||(type==='client'?'Cliente':'Orçamento sem título'))}</span>${action('restore-'+type,'Restaurar',r)}</div>`).join('')}</div>`);
 }
 const pricingFields=[['tax','Imposto padrão (%)','number'],['referral','Comissão padrão (%)','number'],['multiplier','Multiplicador padrão (×)','number',1]];
 function financePricing(){
  return card('Padrões de precificação',`<form data-op-form="financial-pricing"><div class="fields">${pricingFields.map(f=>ctrl(f,(state.settings[f[0]]??blank().settings[f[0]]))).join('')}</div><p class="fine">Aplicados a novos orçamentos e a rascunhos que usam os padrões do Financeiro.</p><button>Salvar padrões financeiros</button></form>`);
 }
 function pricingOverrides(project,defaults=state.settings){
  return project.pricingOverrides??=Object.fromEntries(pricingKeys.map(k=>[k,project.payment[k]!==defaults[k]]));
 }
 function applyPricing(next){
  const previous=state.settings;
  for(const project of api.allProjects()){
   if(project.deletedAt||!['Rascunho',undefined,''].includes(project.status))continue;
   const overrides=pricingOverrides(project,previous);
   for(const field of pricingKeys)if(!overrides[field]&&(field!=='multiplier'||project.mode==='Multiplicador'))project.payment[field]=next[field];
  }
  state.settings=next;api.save();
 }
 function settings(){
  const fields=[['company','Nome na proposta','text',1],...pricingFields,['fixed','Custos fixos mensais (R$)','number'],['hours','Horas produtivas/mês','number']];
  return card('Parâmetros padrão',`<form data-op-form="settings"><div class="fields">${fields.map(f=>ctrl(f,(state.settings[f[0]]??blank().settings[f[0]]))).join('')}</div><p class="fine">Custo fixo por hora: ${money(state.settings.hours?state.settings.fixed/state.settings.hours:NaN)}. Os percentuais sugeridos valem para novos orçamentos.</p><button>Salvar padrões</button></form>`);
 }
 function backup(){
  return card('Dados da Oficina','<p>Baixe os orçamentos e registros deste navegador ou restaure um backup da Oficina.</p><button data-op="backup">Baixar backup completo</button> <button class="secondary" data-op="csv">Exportar financeiro CSV</button><label style="margin-top:15px">Restaurar backup<input type="file" id="op-restore" accept="application/json,.json"></label>');
 }
 function stockActivity(){
  const rows=newestFirst(visibleRecords('moves')).map(move=>{
   const item=state.stock.find(record=>record.id===move.stock);
   return [h([move.date,item?.name||'Material removido',movementProject(move),move.reason].filter(Boolean).join(' · ')),movementAmount(move)];
  });
  return card(scope?'Movimentações do projeto':'Histórico de movimentações',rows.length?breakdown(rows):'<p class="fine">Nenhuma movimentação registrada.</p>');
 }
 const teamPlan=(services=state.nps)=>planTeamWork(api.projects(),state.jobs,today(),services);
 function teamFields(project){
  const {schedules}=teamPlan();
  const schedule=schedules.get(project.team);
  const estimate=schedule&&quoteTeamEstimate(project,schedule,today());
  return `<form data-op-form="team-plan" data-id="${h(project.id)}">
   <div class="fields">${ctrl(['team','Equipe responsável','select',0,()=>teams.map(team=>[team,team+' · livre a partir de '+formatDay(schedules.get(team).free)])],project.team)}
   <label>Dias úteis por ambiente<input name="teamDays" type="number" min="1" max="90" step="1" required value="${h(project.teamDays??defaultTeamDays)}"></label>
   ${ctrl(['teamNotBefore','Data de início prevista','date'],project.teamNotBefore)}
   ${ctrl(['teamEndOn','Data de término prevista','date'],project.teamEndOn)}</div>
   ${estimate?`<p>${estimate.rooms?'Período na agenda':'Simulação sem reserva'}: <strong>${formatDay(estimate.start)} a ${formatDay(estimate.end)}</strong></p>`:''}
   <p class="fine">A equipe é reservada quando os ambientes são aprovados.</p>
   <div class="form-footer"><button type="submit">Salvar equipe e prazo</button> <button type="button" class="secondary" data-go="Gestão de equipe">Ver agenda</button></div></form>`;
 }
 function deliveryRecords(){
  return state.jobs.flatMap(job=>[
   ...(job.deliveryHistory??[]),
   ...(job.stage==='Concluído'?[{
    date:job.completedOn,due:job.completedDue??jobDue(job),team:job.completedTeam||anyQuote(job)?.team
   }]:[])
  ]);
 }
 function reportChart(rows,headings,format,extraHeading='',rowHeading=extraHeading?'Equipe':'Mês'){
  const max=Math.max(1,...rows.flatMap(row=>row.values).filter(Number.isFinite));
  return `<div class="scroll"><table class="report-chart"><thead><tr><th scope="col">${rowHeading}</th>
   ${headings.map(title=>`<th scope="col">${title}</th>`).join('')}${extraHeading?`<th scope="col">${extraHeading}</th>`:''}</tr></thead><tbody>
   ${rows.map(row=>`<tr><th scope="row">${h(row.label)}</th>${row.values.map((value,index)=>`<td><span class="report-measure ${index?'open':''}">
    <span class="report-track" aria-hidden="true"><span class="report-bar" style="width:${Math.max(0,value??0)/max*100}%"></span></span>
    <span>${h(format(value))}</span></span></td>`).join('')}
    ${extraHeading?`<td>${row.comparable?`<span class="report-measure open"><span class="report-track" aria-hidden="true"><span class="report-bar" style="width:${row.onTime/row.comparable*100}%"></span></span>
     <span>${Math.round(row.onTime/row.comparable*100)}% · ${row.onTime}/${row.comparable}</span></span>`:'—'}</td>`:''}</tr>`).join('')}
   </tbody></table></div>`;
 }
 let dashboardYear='';
 function dashboardCharts(){
  const settled=state.ledger.filter(item=>item.status==='Liquidado'&&['Receita','Despesa'].includes(item.type));
  const completed=state.jobs.filter(job=>job.stage==='Concluído');
  const currentYear=today().slice(0,4);
  const year=dashboardYear||currentYear;
  const years=[...new Set([currentYear,year,...settled.map(item=>item.settledOn?.slice(0,4)),
   ...completed.map(job=>job.completedOn?.slice(0,4))].filter(value=>/^\d{4}$/.test(value??'')))].sort().reverse();
  const deliveries=completed.filter(job=>job.completedOn?.startsWith(year+'-')).map(job=>{
   const project=anyQuote(job);
   return {team:job.completedTeam||project?.team,value:project?approvedTotal(project):undefined};
  });
  const teamRows=deliveredProjectTotals(teams,deliveries);
  const missingValues=teamRows.reduce((sum,row)=>sum+row.missingValue,0);
  const missingTeams=deliveries.filter(entry=>!teams.includes(entry.team)).length;
  const missingDates=settled.filter(item=>!item.settledOn).length;
  return card('Indicadores do ano',`<label for="dashboard-year">Ano dos gráficos</label>
   <select id="dashboard-year">${years.map(option=>`<option ${option===year?'selected':''}>${option}</option>`).join('')}</select>`)+
   card('Fluxo de caixa mensal',reportChart(cashFlowForYear(year,settled),['Entradas recebidas','Saídas pagas'],money)+
    `<p class="fine report-note">Lançamentos liquidados no Financeiro, agrupados pela data de pagamento ou recebimento.${missingDates?' Lançamentos sem data de liquidação ficam fora do gráfico.':''}</p>`)+
   card('Entregas por equipe',
    reportChart(teamRows.map(row=>({label:row.label,values:[row.count]})),['Projetos entregues'],String,'','Equipe')+
    reportChart(teamRows.map(row=>({label:row.label,values:[row.value]})),['Valor dos projetos entregues'],money,'','Equipe')+
    `<p class="fine report-note">Projetos concluídos no ano selecionado. O valor vem do orçamento aprovado vinculado.${missingValues?' Projetos sem valor aprovado entram na contagem e ficam fora da soma em reais.':''}${missingTeams?' Projetos sem equipe ficam fora do comparativo.':''}</p>`);
 }
 function dashboardReports(approved){
  const months=reportMonths(today());
  const deliveries=deliveryRecords();
  const linked=new Set(state.jobs.map(job=>job.quote));
  const pending=[...state.jobs.filter(job=>job.stage!=='Concluído'),
   ...approved.filter(project=>!linked.has(project.id)).map(project=>({quote:project.id}))];
  const deliveryFlow=monthlyFlow(months,deliveries.map(entry=>({date:entry.date,value:1})),pending.map(job=>({date:jobDue(job),value:1})));
  const receipts=state.ledger.filter(item=>item.type==='Receita');
  const paid=receipts.filter(item=>item.status==='Liquidado');
  const open=receipts.filter(item=>item.status==='Pendente');
  const receiptFlow=monthlyFlow(months,paid.map(item=>({date:item.settledOn,value:item.amount})),open.map(item=>({date:item.date,value:item.amount})));
  const missingDeliveries=deliveries.filter(entry=>!entry.date).length;
  const missingReceipts=paid.filter(item=>!item.settledOn).length;
  return card('Fluxo de entregas',reportChart(deliveryFlow,['Entregues','Em aberto no prazo previsto'],String)+
   `<p class="fine report-note">Entregas pela data de conclusão. Projetos em aberto pelo prazo registrado.${missingDeliveries?' '+missingDeliveries+' entrega(s) sem data ficaram fora do gráfico.':''}</p>`)+
   card('Fluxo de recebimentos',reportChart(receiptFlow,['Recebido','A receber por vencimento'],money)+
   `<p class="fine report-note">Recebimentos pela data de liquidação. Valores em aberto pelo vencimento.${missingReceipts?' '+missingReceipts+' lançamento(s) liquidado(s) sem data ficaram fora do gráfico.':''}</p>`);
 }
 function teamReport(month){
  const deliveries=deliveryRecords().filter(entry=>inMonth(entry.date,month));
  const rows=teamPerformance(teams,deliveries);
  const unclassified=deliveries.filter(entry=>!entry.date||!teams.includes(entry.team)).length;
  return card('Rendimento de entregas por equipe',reportChart(rows,['Entregas registradas'],String,'No prazo')+
   `<p class="fine report-note">A pontualidade no mês usa as entregas com prazo registrado.${unclassified?' '+unclassified+' entrega(s) sem data ou equipe ficaram fora do gráfico.':''}</p>`);
 }
 function updateCompletion(job,previous,explicitDate){
  if(job.stage!=='Concluído'){
   delete job.completedOn;delete job.completedDue;delete job.completedTeam;
   return;
  }
  const date=explicitDate||previous?.completedOn||(previous?.stage!=='Concluído'?today():'');
  if(!date)return;
  job.completedOn=date;
  job.completedDue=previous?.completedDue??jobDue(job)??'';
  job.completedTeam=previous?.completedTeam??anyQuote(job)?.team??'';
 }
 let agendaTeam='';
 function teamAgenda(){
  const {schedules,unassigned}=teamPlan();
  const activeJobs=state.jobs.filter(job=>!job.deletedAt&&job.stage!=='Concluído');
  const jobsByQuote=new Map(activeJobs.map(job=>[withQuote(job)?.id,job]));
  const planned=new Set([...schedules.values()].flatMap(schedule=>schedule.entries.map(({project})=>project.id)));
  const extraJobs=activeJobs.filter(job=>!planned.has(withQuote(job)?.id));
  const jobTeam=job=>[withQuote(job)?.team,job.team,job.owner].find(team=>teams.includes(team));
  const headings=['Projeto ou serviço','Cliente','Etapa','Início','Término previsto','Prazo de entrega','Ações'];
  const date=value=>h(formatDay(value)||'—');
  const clientFor=(project,job)=>h((project&&clientName(project))||clientById(job?.clientId)?.name||'—');
  const open=(project,job)=>job?action('open-production-card','Abrir projeto',job):project?action('open-quote','Abrir orçamento',project):'';
  const pendingRow=job=>{
   const project=withQuote(job);
   return [h(job.name||project?.name||'Projeto'),clientFor(project,job),h(job.stage||'Em andamento'),date(job.startedOn||project?.teamNotBefore||job.teamNotBefore),
    date(project?.teamEndOn||job.teamEndOn),date(jobDue(job)),open(project,job)+(project?' '+action('open-quote','Abrir orçamento',project):'')];
  };
  const summary=card('Agenda completa das equipes',`<label for="agenda-team">Exibir equipe</label><select id="agenda-team"><option value="">Todas as equipes</option>
   ${[...teams,'Sem equipe'].map(team=>`<option value="${h(team)}" ${agendaTeam===team?'selected':''}>${h(team)}</option>`).join('')}</select>
   <p class="fine">Projetos em andamento aparecem mesmo sem previsão. Os períodos reservados seguem os ambientes aprovados e os serviços agendados.</p>
   <button type="button" data-op="schedule-service">Agendar manutenção ou pós-venda</button>`);
  const visibleTeams=agendaTeam?teams.filter(team=>team===agendaTeam):teams;
  const calendars=visibleTeams.map(team=>{
   const {entries,services,free}=schedules.get(team);
   const deliveries=entries.map(({project,rooms,start,end,conflict})=>{
    const job=jobsByQuote.get(project.id);
    const due=job?jobDue(job):rooms.map(room=>deliveryDate(room.approvedOn,project.deliveryDays)).filter(Boolean).sort()[0];
    const labels=rooms.map(room=>room.name).join(', ');
    const notices=[due&&end>due?'Previsão após o prazo de entrega.':'',conflict?'Previsão recalculada por conflito na agenda.':''].filter(Boolean).join(' ');
    return {date:start,row:[h(quoteTitle(project))+(labels?`<br><small>${h(labels)}</small>`:''),clientFor(project,job),h(job?.stage||'Aguardando produção'),
     date(start)+(job?.startedOn?`<br><small>Início real ${date(job.startedOn)}</small>`:''),date(end),date(due),
     `${open(project,job)}${job?' '+action('open-quote','Abrir orçamento',project):''}${notices?`<p class="fine">${h(notices)}</p>`:''}
     <details><summary>Ajustar previsão</summary><form data-op-form="team-end" data-id="${h(project.id)}">
     ${ctrl(['teamEndOn','Data de término prevista','date'],project.teamEndOn)}
     <button type="submit" class="secondary">Salvar término</button></form></details>`]};
   });
   const appointments=services.map(service=>({date:service.date,row:[h(service.serviceType+' · '+service.name)+(service.notes?`<br><small>${h(service.notes)}</small>`:''),clientFor(withQuote(service)),
    h(service.serviceStatus||'Pendente'),date(service.date),date(service.date),'—',action('edit-scheduled-service','Editar serviço',service)]}));
   const rows=[...deliveries,...appointments].sort((a,b)=>a.date.localeCompare(b.date)).map(({row})=>row);
   rows.push(...extraJobs.filter(job=>jobTeam(job)===team).map(pendingRow));
   return card(h(team),`<p class="fine">Próxima disponibilidade calculada · ${date(free)}</p>`+
    managementTable(headings,rows,'Nenhum projeto ou serviço na agenda.'));
  }).join('');
  const withoutTeam=extraJobs.filter(job=>!jobTeam(job));
  const represented=new Set(withoutTeam.map(job=>withQuote(job)?.id));
  const unassignedRows=[...withoutTeam.map(pendingRow),...unassigned.filter(project=>!represented.has(project.id)&&!jobsByQuote.has(project.id)).map(project=>
   [h(quoteTitle(project)),clientFor(project),'Aguardando produção','—','—',date(projectDelivery(project)),action('open-quote','Definir equipe',project)])];
  return summary+calendars+(!agendaTeam||agendaTeam==='Sem equipe'?card('Projetos sem equipe',
   managementTable(headings,unassignedRows,'Nenhum projeto sem equipe.')):'');
 }
 let managementMonth='';
 const teamReportMonth=()=>managementMonth||today().slice(0,7);
 function managementTable(headings,rows,empty){
  return rows.length?`<div class="scroll"><table><thead><tr>${headings.map(heading=>'<th scope="col">'+heading+'</th>').join('')}</tr></thead>
   <tbody>${rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`:`<p class="fine">${empty}</p>`;
 }
 function teamManagement(){
  const month=teamReportMonth();
  const regular=state.settings.teamMonthlyCosts?.[month]??{};
  const costs=teamMonthlyCosts(teams,api.allProjects(),regular,month);
  const completed=newestFirst(state.jobs.filter(job=>job.stage==='Concluído'&&inMonth(job.completedOn,month)),{date:'completedOn'}).map(job=>{
   const project=anyQuote(job);
   const team=job.completedTeam||project?.team;
   const finances=project&&projectFinances(project,approvedTotal(project),state.settings.teamDailyRates?.[team],stockItem);
   return {job,project,team,finances};
  });
  const summarize=(entries,key)=>entries.every(entry=>Number.isFinite(entry.finances?.[key]))?entries.reduce((sum,entry)=>sum+entry.finances[key],0):undefined;
  const sales=teams.map(team=>{
   const entries=completed.filter(entry=>entry.team===team);
   return [h(team),entries.length,money(summarize(entries,'sale')),money(summarize(entries,'profit'))];
  });
  const postSales=newestFirst(state.nps.filter(record=>['Manutenção','Pós-venda'].includes(record.serviceType)&&inMonth(record.date,month)),{date:'date'});
  return teamAgenda()+card('Competência',`<label>Mês dos relatórios<input id="team-report-month" type="month" value="${h(month)}"></label>`)+
   card('Resumo financeiro das entregas por equipe',managementTable(['Equipe','Projetos concluídos','Valor dos projetos entregues','Lucro direto'],sales,'')+
    '<p class="fine">Os valores usam o Resumo financeiro de cada projeto. Um traço indica dados pendentes.</p>')+
   card('Custo mensal de equipe',`<form data-op-form="team-monthly-cost" data-id="${h(month)}">
    ${managementTable(['Equipe','Custo regular (R$)','Horas extras (R$)','Total (R$)'],costs.map(({team,base,extras,total})=>[h(team),`<input aria-label="Custo regular de ${h(team)}" name="${h(team)}" type="number" min="0" max="100000000" step="0.01" value="${h(base)}">`,money(extras),money(total)]),'')}
    <p class="fine">As horas extras vêm das Despesas extras dos projetos, pela data do lançamento.</p><button type="submit">Salvar custos regulares</button></form>`)+
   card('Projetos concluídos no mês',managementTable(['Equipe','Projeto','Conclusão','Valor entregue','Lucro direto','Dias trabalhados'],completed.map(({job,project,team,finances})=>[
    h(team||'Sem equipe'),h(job.name||project?.name||'Projeto'),formatDay(job.completedOn),money(finances?.sale),money(finances?.profit),h(project?.actualFinances?.days??'—')
   ]),'Nenhum projeto concluído com data no mês selecionado.'))+
   teamReport(month)+
   card('Comparativo financeiro das entregas',reportChart(teams.map(team=>{
    const entries=completed.filter(entry=>entry.team===team);
    return {label:team,values:[summarize(entries,'sale')]};
   }),['Valor dos projetos entregues'],money,'','Equipe'))+
   card('Manutenções e pós-venda por equipe',managementTable(['Equipe','Serviço','Cliente ou projeto','Data','Situação','Descrição'],postSales.map(record=>[
    h(record.serviceTeam||anyQuote(record)?.team||'Sem equipe'),h(record.serviceType),h(record.name),formatDay(record.date),h(record.serviceStatus||'Pendente'),h(record.notes||'')
   ]),'Nenhum serviço registrado no mês selecionado.')+'<button type="button" class="secondary" data-op="schedule-service">Agendar manutenção ou pós-venda</button>');
 }
 function render(name){
  if(name==='Produção'&&productionView==='completed')return card('Projetos finalizados',productionNavigation()+filters(name)+`<div id="op-list">${list(name,filtered(name))}</div>`);
  if(name==='Gestão de equipe')return teamManagement();
  if(name==='Painel'){
   const ps=api.projects(), approved=ps.filter(p=>p.status==='Aprovado'||p.roomApprovals?.length);
   return card('Visão da operação',metrics([['Orçamentos',ps.length],['Aprovados',approved.length],['Em produção',state.jobs.filter(j=>j.stage!=='Concluído').length]]))+dashboardCharts()+dashboardReports(approved)+
    card('Indicadores',breakdown([['Clientes',activeClients().length],['Briefings',state.briefs.length],['Vendas aprovadas',money(approved.reduce((t,p)=>t+(approvedTotal(p)||0),0))],['A receber',money(total(state.ledger,'Receita','Pendente'))],['A pagar',money(total(state.ledger,'Despesa','Pendente'))],['Itens com estoque baixo',state.stock.filter(i=>stockQty(i)<=i.min).length]]));
  }
  if(name==='Configurações')return settings();
  if(name==='Backup')return backup();
  if(name==='Orçamentos')return card('Carteira de orçamentos',`<form class="bar" data-op-form="new-quote">${ctrl(['client','Selecionar cliente cadastrado','select',0,clientOptions])}<div><button>Novo orçamento</button> <button type="button" class="secondary" data-go="Clientes">Cadastrar cliente</button></div></form>${filters(name)}<div id="op-list"> ${quotes()}</div>`)+trash('quote');
  if(name==='Clientes')return context()+card('Atendimento dos clientes',`<div class="client-view-controls" aria-label="Ações de clientes">
   <button type="button" data-op="new-client">＋ Novo cliente</button>
   <button type="button" class="secondary" data-op="clients-view" data-view="board" aria-pressed="${clientsView==='board'}">Kanban</button>
   <button type="button" class="secondary" data-op="clients-view" data-view="list" aria-pressed="${clientsView==='list'}">Lista</button>
  </div>${filters(name)}<div id="op-list">${clientRecords()}</div>`)+form(name)+trash('client');
  if(name==='Detalhamentos'){
   const briefs=newestFirst(state.briefs.filter(item=>!item.deletedAt&&(!api.inProductionCard?.()||withQuote(item)?.id===scope?.id)));
   const picker=ctrl(['detailBrief','Projeto / briefing','select',0,()=>briefs.map(item=>[item.id,[item.name,clientById(item.client||anyQuote(item)?.clientId)?.name].filter(Boolean).join(' · ')])],detailBrief);
   const selectedBrief=briefs.find(item=>item.id===detailBrief);
   return card('Detalhamentos do projeto',briefs.length?picker+(selectedBrief?briefingFiles(selectedBrief.id,h,'details'):'<p class="fine">Selecione o briefing para ver ou enviar PDFs, imagens e projetos Promob.</p>'):'<p class="fine">Cadastre um briefing para vincular os arquivos de detalhamento.</p><button type="button" data-go="Briefings">Abrir briefings</button>');
  }
  const clientBriefingHeading=name==='Briefings'&&briefingClient?card('Briefings de '+h(clientById(briefingClient)?.name),
   '<button type="button" class="secondary" data-go="Clientes">Voltar aos clientes</button> <button type="button" class="secondary" data-op="clear-scope">Ver todos os briefings</button>'):'';
  const extra=name==='Plano de corte'?cutting():name==='Pós-venda'?card('Agenda compartilhada','<button type="button" class="secondary" data-go="Gestão de equipe">Consultar calendário de entregas e serviços</button>')+nps():'';
  const production=name==='Produção'?card('Etapas de produção',productionNavigation()+breakdown(stages.filter(stage=>stage!=='Concluído').map(s=>[s,visibleRecords('jobs').filter(j=>j.stage===s).length]))):'';
  const inventoryImport=name==='Estoque'?card('Importar estoque do MarcenPro','<form data-op-form="import-stock"><label>CSV do MarcenPro<input name="inventory" type="file" accept=".csv,text/csv" required></label><p class="fine">Cadastros existentes com o mesmo nome, categoria e unidade são preservados.</p><button>Importar estoque</button></form>'):'';
  const catalogLink=name==='Estoque'?card('Catálogos','<button type="button" class="secondary" data-go="Catálogos">Abrir catálogos</button>'):'';
  return clientBriefingHeading+catalogLink+inventoryImport+(linked.includes(name)||['Clientes','Briefings'].includes(name)?context():'')+(name==='Financeiro'&&!api.inProductionCard?.()?financePricing():'')+extra+production+(name==='Produção'&&scope?.roomApprovals?.length?card('Ambientes aprovados',approvalDetails(scope)):'')+form(name)+(name==='Financeiro'?finance():card('Registros',filters(name)+`<div id="op-list">${list(name,filtered(name))}</div>`))+(name==='Estoque'?(stockSelection?movement(stockSelection):'')+stockActivity():'')+(name==='Clientes'?trash('client'):'');
 }
 let stockSelection, clientsView='board', briefingClient='', detailBrief='';
 function show(){api.render();if(feedback){view.insertAdjacentHTML('afterbegin',`<p class="alert" role="status">${h(feedback)}</p>`);feedback='';}}
 function reset(){approvalEditor='';selected='';search='';marker='';stockSelection=null;scope=null;briefingClient='';detailBrief='';seed={};plan=null;}
 function download(file,contents,type){
  const url=URL.createObjectURL(new Blob([contents],{type}));const a=document.createElement('a');a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 async function click(event){
  const b=event.target.closest('[data-op]');if(!b)return;
  const name=api.screen(),act=b.dataset.op;
  if(name==='Produção'&&act==='production-view'){
   productionView=b.dataset.view==='completed'?'completed':'active';
   marker='';search='';selected='';show();return;
  }
  if(name==='Clientes'&&act==='new-client'){
   if(selected){selected='';seed={};show();}
   const form=view.querySelector('form[data-op-form="Clientes"]');
   form?.scrollIntoView({block:'start'});
   form?.elements.namedItem('name')?.focus({preventScroll:true});
   return;
  }
  if(name==='Clientes'&&act==='clients-view'){
   clientsView=b.dataset.view==='list'?'list':'board';
   show();view.querySelector('[data-op="clients-view"][aria-pressed="true"]')?.focus();
   return;
  }
  const group=def[name]?.[0], item=group&&state[group].find(x=>x.id===b.dataset.id);
  const p=api.projects().find(x=>x.id===b.dataset.id);
  if(['trash-client','trash-quote','restore-client','restore-quote'].includes(act)){
   const isClient=act.endsWith('client'), remove=act.startsWith('trash');
   const record=(isClient?state.clients:api.allProjects()).find(r=>r.id===b.dataset.id);
   if(!record)return;
   const label=isClient?'cliente':'orçamento';
   const deletedAt=record.deletedAt;
   if(remove&&!await api.confirmAction({
    title:'Excluir '+label,
    message:`Mover “${record.name||record.client||label}” para a lixeira? Você pode restaurar o registro depois. Os dados vinculados ficarão disponíveis.`,
    button:'Mover para a lixeira'
   }))return;
   if(remove){record.deletedAt=new Date().toISOString();selected='';}
   else delete record.deletedAt;
   const saved=isClient?persist():api.changedProjects();
   if(!saved){
    if(remove)delete record.deletedAt;
    else record.deletedAt=deletedAt;
    if(!isClient)api.changedProjects();
    feedback='Não foi possível gravar a alteração neste navegador.';
   }else feedback=remove?'Registro movido para a lixeira.':'Registro restaurado.';
   show();return;
  }
  if(act==='open-production-card'&&['Produção','Gestão de equipe'].includes(name)){
   const job=productionJob(b.dataset.id);
   if(job&&!job.deletedAt)api.openProductionCard(job,withQuote(job));
   return;
  }
  if(act==='create-production-quote'){
   const job=productionJob(b.dataset.id);
   if(!job||withQuote(job))return;
   const created=api.createProductionQuote(job.name);
   job.quote=created.id;
   transferProductionPlanning(job,created);
   persist();api.save();api.openProductionCard(job,withQuote(job));return;
  }
  if(act==='financial-summary'){if(hasProjectApproval(p))go('Despesas',p);return;}
  if(act==='schedule-service'){
   go('Pós-venda',null,{seed:{serviceType:'Manutenção',serviceStatus:'Pendente',date:today()}});return;
  }
  if(act==='edit-scheduled-service'){
   const service=state.nps.find(record=>record.id===b.dataset.id&&isTeamService(record));
   if(service)go('Pós-venda',null,{selected:service.id});
   return;
  }
  if(act==='clear-scope'){go(name);return;}
  if(act==='client-quote'){api.newProject({client:item.name,clientId:item.id});return;}
  if(act==='client-briefings'&&name==='Clientes'&&item){
   const briefs=clientBriefings(item.id);
   go('Briefings',null,{briefingClient:item.id,selected:briefs.length===1?briefs[0].id:''});
   const panel=view.querySelector('[data-brief-files]');
   if(panel)panel.open=true;
   return;
  }
  if(act==='client-quotes'){reset();search=item.name;api.go('Orçamentos');return;}
  if(act==='quote-customer'){
   const customer=clientById(p.clientId);
   go('Clientes',p,{selected:customer?.id,seed:{name:p.client||''}});return;
  }
  if(act==='quote-brief'){
   go('Briefings',p,{selected:p.briefing,seed:{name:quoteTitle(p),client:p.clientId||''}});return;
  }
  if(act==='quote-production'){
   go('Produção',p,{selected:state.jobs.find(j=>j.quote===p.id)?.id,seed:{name:quoteTitle(p)}});return;
  }
  if(act.startsWith('scope-')){
   const target=act.slice(6);
   const defaults=target==='Financeiro'?{name:'Venda · '+quoteTitle(p),type:'Receita',amount:approvedTotal(p)??api.result(p).sale}
    :target==='Pós-venda'?{name:clientName(p)||quoteTitle(p),date:today()}:{};
   go(target,p,{seed:defaults});return;
  }
  if((act==='approve-rooms'||act==='close-approval')&&p){
   if(act==='approve-rooms'&&!quoteRooms(p).length){
    feedback='Adicione um ambiente ao orçamento antes de aprová-lo.';show();return;
   }
   if(act==='close-approval'){
    const form=Array.from(view.querySelectorAll('form[data-op-form="approve-rooms"]')).find(form=>form.dataset.id===p.id);
    if(form)api.committed(form);
   }
   approvalEditor=act==='approve-rooms'?p.id:'';
   show();view.querySelector('form[data-op-form="approve-rooms"] input')?.focus();
   return;
  }
  if(act==='stock-use'){
   api.useStock(scope,stockSeed(item));return;
  }
  if(act==='project-details'&&name==='Briefings'&&item){go('Detalhamentos',null,{detailBrief:item.id});return;}
  if(act==='brief-files'&&name==='Briefings'&&item){
   selected=item.id;show();
   const panel=view.querySelector('[data-brief-files]');
   if(panel){panel.open=true;panel.scrollIntoView({block:'start'});}
   return;
  }
  if(act==='edit'){selected=item.id;show();view.querySelector('form')?.scrollIntoView({block:'start'});return;}
  if(act==='cancel'){for(const form of view.querySelectorAll('form[data-op-form]'))if((selected&&form.dataset.record===selected)||form.dataset.opForm==='movement')api.committed(form);selected='';stockSelection=null;}
  if(act==='remove'){
   if(!item||!await api.confirmAction({title:'Excluir registro',message:`Excluir “${item.name}” definitivamente?`,button:'Excluir registro'}))return;
   state[group]=state[group].filter(x=>x.id!==item.id);selected='';stockSelection=null;plan=null;
  }
  if(act==='settle'&&item?.status==='Pendente'){item.status='Liquidado';item.settledOn=today();}
  if((act==='movement'||act==='stock-out')&&item){
   stockSelection={...item,stockOut:act==='stock-out'};
   show();view.querySelector('form[data-op-form="movement"] [name="qty"]')?.focus();return;
  }
  if(act==='convert'){
   if(anyQuote(item))return;
   const created=api.newProject({name:item.name,client:clientById(item.client)?.name||'',clientId:item.client,rooms:item.room?[item.room]:[],briefing:item.id});
   item.quote=created.id;persist();return;
  }
  if(act==='room-editor'){api.editRooms(p);return;}
  if(act==='open-quote'){reset();api.openProject(p);return;}
  if(act==='job'){
   if(state.jobs.some(j=>j.quote===p.id)){feedback='Este orçamento já está vinculado a um projeto.';}
   else{state.jobs.push({id:id(),createdAt:new Date().toISOString(),quote:p.id,name:p.name||p.client||'Projeto',stage:stages[0],due:'',owner:'',notes:''});feedback='Projeto criado em Produção.';}
  }
  if(act==='proposal'){
   api.choosePayment(p,buildProposal);return;
  }
  if(act==='backup')download('backup-oficina.json',JSON.stringify({format:'oficina-v1',projects:api.allProjects(),operations:state}),'application/json');
  if(act==='csv'){
   const csv=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';
   download('financeiro-oficina.csv','\uFEFF'+[['Descrição','Tipo','Categoria','Valor','Vencimento','Status'],...state.ledger.map(i=>[i.name,i.type,i.category,i.amount,i.date,i.status])].map(r=>r.map(csv).join(';')).join('\n'),'text/csv;charset=utf-8');
  }
  persist();show();
 }
 async function importStock(form){
  const file=form.elements.inventory.files[0];
  if(!file)return;
  const button=form.querySelector('button');
  button.disabled=true;
  try{
   if(file.size>2_000_000)throw Error('O CSV deve ter até 2 MB.');
   const rows=readStockCsv(await file.text());
   const {materials,movements,skipped}=mergeStock(rows,state.stock,id,today());
   if(materials.length){
    const createdAt=new Date().toISOString();
    state.stock.push(...materials.map(item=>({...item,createdAt})));
    state.moves.push(...movements.map(move=>({...move,createdAt})));
    persist();
   }
   feedback=materials.length+' materiais importados. '+skipped+' cadastros existentes preservados.';
   api.committed(form);
  }catch(error){
   feedback=error.message;
  }finally{
   button.disabled=false;
   show();
  }
 }
 function submit(event){
  const form=event.target,name=form.dataset.opForm;
  if(!name)return;
  event.preventDefault();
  if(name==='import-stock'){void importStock(form);return;}
  if(name==='team-plan'||name==='team-end'){
   const project=api.projects().find(p=>p.id===form.dataset.id);
   if(!project)return;
   const fields=new FormData(form);
   const end=fields.get('teamEndOn');
   const planning=name==='team-plan';
   const team=fields.get('team'),days=Number(fields.get('teamDays')),notBefore=fields.get('teamNotBefore');
   if((end&&!validTeamEnd(end))||(planning&&((team&&!teams.includes(team))||!validTeamDays(days)||(end&&notBefore&&end<notBefore)))){
    feedback='Confira a equipe, a duração e a data de término.';show();return;
   }
   if(planning)Object.assign(project,{team,teamDays:days,teamNotBefore:notBefore});
   if(end)project.teamEndOn=end;
   else delete project.teamEndOn;
   api.committed(form);api.save();
   feedback=planning?'Planejamento da equipe salvo.':'Data de término atualizada.';show();return;
  }
  if(name==='approve-rooms'){
   const project=api.projects().find(p=>p.id===form.dataset.id);
   if(!project)return;
   const q=api.result(project);
   const rooms=quoteRooms(project,q.sale,q.roomPricing);
   const keys=new Set(Array.from(new FormData(form),([,key])=>key));
   const selected=rooms.filter(room=>keys.has(room.key));
   const previous=project.roomApprovals??[];
   if(!selected.length&&!previous.length&&project.status!=='Aprovado'){
    feedback='Selecione ao menos um ambiente para aprovar.';show();return;
   }
   if(selected.length&&(!validDeliveryDays(project.deliveryDays)||selected.some(room=>!previous.some(saved=>saved.key===room.key)&&!Number.isFinite(room.sale)))){
    feedback='Preencha o prazo em dias úteis e calcule o valor dos ambientes selecionados no orçamento.';show();return;
   }
   const today=todayInBrazil();
   const legacyDate=!project.roomApprovals&&project.status==='Aprovado'?project.approvedOn:undefined;
   const approvals=selected.map(room=>previous.find(saved=>saved.key===room.key)
    ??{key:room.key,name:room.name,sale:room.sale,approvedOn:legacyDate||today});
   if(!previous.length&&approvals.length)project.statusBeforeRoomApproval=['Rascunho','Enviado','Recusado'].includes(project.status)?project.status:'Enviado';
   const job=state.jobs.find(item=>item.quote===project.id);
   let reopenedJob=false;
   if(job?.stage==='Concluído'&&approvals.some(room=>!previous.some(saved=>saved.key===room.key))){
    job.completedTeamRooms??=approvedTeamRooms(project).map(room=>room.key);
    if(approvals.some(room=>!job.completedTeamRooms.includes(room.key))){
     if(job.completedOn)(job.deliveryHistory??=[]).push({date:job.completedOn,due:job.completedDue,team:job.completedTeam});
     job.stage=stages[0];
     updateCompletion(job);
     delete project.teamEndOn;
     reopenedJob=true;
    }
   }
   project.roomApprovals=approvals;
   delete project.approvedSale;
   project.status=!approvals.length?(project.statusBeforeRoomApproval||'Enviado'):approvals.length===rooms.length?'Aprovado':'Parcialmente aprovado';
   if(approvals.length)project.approvedOn=approvals.map(room=>room.approvedOn).sort()[0];
   else delete project.approvedOn;
   api.committed(form);
   approvalEditor='';
   if(reopenedJob)persist();
   api.save();
   feedback=approvals.length?'Aprovação dos ambientes salva.':'Aprovação dos ambientes retirada.';
   show();return;
  }
  const f=Object.fromEntries(new FormData(form));
  for(const e of form.querySelectorAll('input[type=number]'))f[e.name]=e.value===''?'':Number(e.value);
  if(name==='brief-room-note'){
   const brief=state.briefs.find(r=>r.id===form.dataset.id&&!r.deletedAt);
   if(!brief||api.screen()!=='Briefings')return;
   const room=String(f.room??'').trim().replace(/\s+/g,' '),text=String(f.text??'').trim();
   if(!room||!text||room.length>80||text.length>4000){
    feedback='Informe o ambiente e a anotação.';show();return;
   }
   const entries=brief.roomEntries??=[];
   const previousRoom=entries.find(entry=>normalizeName(entry.room)===normalizeName(room))?.room;
   entries.push({id:id(),room:previousRoom||room,text,postedAt:new Date().toISOString()});
   api.committed(form);
   persist();if(!feedback)feedback='Anotação registrada.';
   show();view.querySelector('form[data-op-form="brief-room-note"] [name="room"]')?.focus();
   return;
  }
  if(name==='new-quote'){
   const c=clientById(f.client);
   api.newProject(c?{clientId:c.id,client:c.name}:{});return;
  }
  if(name==='team-monthly-cost'){
   const month=form.dataset.id;
   if(!validMonth(month)||teams.some(team=>f[team]!==''&&(!Number.isFinite(f[team])||f[team]<0||f[team]>100000000)))return;
   (state.settings.teamMonthlyCosts??={})[month]=Object.fromEntries(teams.filter(team=>f[team]!=='').map(team=>[team,f[team]]));
   api.committed(form);persist();feedback='Custos regulares do mês salvos.';show();return;
  }
  if(name==='settings'||name==='financial-pricing'){
   f.referral=f.referral===''?0:f.referral;
   if(!(f.multiplier>0&&f.multiplier<=1000)||Number(f.tax)+f.referral>=100){
    feedback='Informe um multiplicador de até 1.000× e mantenha imposto mais comissão abaixo de 100%.';show();return;
   }
   applyPricing({...state.settings,...f});
   feedback='Padrões financeiros salvos.';
  }else if(name==='plan'){
   const pieces=visibleRecords('cut');
   const qty=pieces.reduce((n,p)=>n+p.qty,0);
   if(!qty||qty>2500||f.gap>=Math.min(f.width,f.height)){feedback='Informe até 2.500 peças e medidas válidas para chapa e serra.';show();return;}
   cutOptions={...f,rotate:!!f.rotate};state.settings.cutOptions=cutOptions;plan=cutPlan(pieces,cutOptions.width,cutOptions.height,cutOptions.gap,cutOptions.rotate);
  }else if(name==='movement'){
   const item=stockItem(form.dataset.id);
   if(!item){feedback='Este material não está mais cadastrado.';show();return;}
   if(!Number.isFinite(f.qty)||f.qty<=0||!['Entrada','Saída'].includes(f.direction)){
    feedback='Informe uma quantidade positiva e uma operação válida.';show();return;
   }
   const delta=f.direction==='Saída'?-f.qty:f.qty;
   if(delta<0&&stockQty(item)+delta< -1e-8){feedback='Saldo insuficiente para esta baixa.';show();return;}
   const outgoing=f.direction==='Saída';
   if(outgoing&&!['Uso geral','Para projeto'].includes(f.usage)){feedback='Selecione o motivo da saída.';show();return;}
   const forProject=outgoing&&f.usage==='Para projeto';
   const [type,...parts]=(forProject?f.destination||'':'').split(':');
   const target=parts.join(':');
   const job=type==='job'&&state.jobs.find(record=>record.id===target&&!record.deletedAt&&record.stage!=='Concluído');
   const quote=type==='quote'&&api.projects().find(record=>record.id===target);
   const team=outgoing&&teams.includes(f.team)?f.team:'';
   if(forProject&&!job&&!quote){feedback='Selecione o projeto que vai receber o material.';show();return;}
   if(outgoing&&f.team&&!team){feedback='Selecione uma equipe válida.';show();return;}
   state.moves.push({id:id(),createdAt:new Date().toISOString(),stock:item.id,delta,quote:quote?.id||job?.quote||'',job:job?.id||'',
    team,projectName:job?.name||(quote?quoteTitle(quote):''),reason:outgoing?f.usage:f.reason,date:today()});
   feedback='Movimentação registrada. Saldo: '+formatQty(stockQty(item))+' '+item.unit+'. Confira a sincronização no topo da página.';
  }else{
   const group=def[name][0], index=state[group].findIndex(x=>x.id===selected);
   const previous=state[group][index];
   if(typeof f.name==='string'&&!f.name.trim()){
    feedback='Preencha a identificação do registro.';show();return;
   }
   if(name==='Produção'&&f.quote&&state.jobs.some(job=>job.quote===f.quote&&job.id!==selected)){
    feedback='Este orçamento já tem um projeto de produção. Edite o projeto vinculado.';show();return;
   }
   const record={...(['Clientes','Briefings','Produção'].includes(name)?previous:undefined),...f,id:index<0?id():selected,createdAt:previous?previous.createdAt:new Date().toISOString()};
   if((name==='Produção'&&f.completedOn>today())||(name==='Financeiro'&&f.settledOn>today())){
    feedback='A data registrada não pode ser futura.';show();return;
   }
   if(name==='Pós-venda'){
    if(record.serviceType==='Pesquisa de satisfação'&&!Number.isFinite(record.score)){
     feedback='Informe a nota de satisfação.';show();return;
    }
    if(isTeamService(record)){
     if(!record.date||!teams.includes(record.serviceTeam)){
      feedback='Informe a equipe e a data do serviço.';show();return;
     }
     if(record.serviceStatus!=='Realizado'&&(!previous||!isTeamService(previous)||previous.date!==record.date||previous.serviceTeam!==record.serviceTeam||previous.serviceStatus==='Realizado')){
      const schedule=teamPlan(state.nps.filter(service=>service.id!==record.id)).schedules.get(record.serviceTeam);
      if(!isTeamWorkday(record.date)||record.date<today()){
       feedback='Selecione um dia útil a partir de hoje para agendar o serviço.';show();return;
      }
      if(schedule.services.some(service=>service.id!==record.id&&service.date===record.date)
       ||schedule.entries.some(entry=>entry.start<=record.date&&entry.end>=record.date)){
       feedback='A equipe já tem um compromisso nessa data. Confira o calendário em Gestão de equipe e escolha outro dia.';show();return;
      }
     }
     delete record.score;
    }
   }
   if(name==='Financeiro'){
    record.settledOn=record.status==='Liquidado'?(f.settledOn||previous?.settledOn||(previous?.status!=='Liquidado'?today():'')):'';
   }
   if(name==='Produção'){
    if(f.due===undefined)record.due=previous?.due||'';
    if((record.startedOn&&record.completedOn&&record.startedOn>record.completedOn)
     ||(record.teamNotBefore&&record.teamEndOn&&record.teamNotBefore>record.teamEndOn)
     ||(record.daysWorked!==undefined&&record.daysWorked!==''&&(!Number.isFinite(record.daysWorked)||record.daysWorked<0||record.daysWorked>3650))){
     feedback='Confira a ordem das datas e a quantidade de dias trabalhados.';show();return;
    }
    updateCompletion(record,previous,f.completedOn);
    if(previous?.quote!==record.quote)delete record.completedTeamRooms;
    const project=withQuote(record);
    transferProductionPlanning(record,project);
    if(record.stage==='Concluído'&&project)record.completedTeamRooms=approvedTeamRooms(project).map(room=>room.key);
    else if(project&&record.completedTeamRooms?.length===approvedTeamRooms(project).length)delete record.completedTeamRooms;
   }
   if(name==='Clientes'){
    if(previous?.address&&previous.street===undefined)record.previousAddress=previous.address;
    record.address=[[f.street,f.addressNumber].filter(Boolean).join(', '),f.neighborhood,
     [f.city,f.state].filter(Boolean).join(' - ')].filter(Boolean).join(', ')||record.previousAddress||'';
   }
   if(index<0)state[group].push(record);else state[group][index]=record;
   if(name==='Produção'&&withQuote(record))api.save();
   if(name==='Clientes'&&scope){
    scope.clientId=record.id;scope.client=record.name;api.save();
   }
   if(name==='Briefings'){
    const old=previous&&anyQuote(previous), quote=api.allProjects().find(p=>p.id===record.quote);
    if(old&&old!==quote&&old.briefing===record.id)delete old.briefing;
    if(quote){
     const former=state.briefs.find(b=>b.id===quote.briefing&&b.id!==record.id);
     if(former&&former.quote===quote.id)former.quote='';
     quote.briefing=record.id;
     if(!quote.clientId&&clientById(record.client)){
      quote.clientId=record.client;quote.client=clientById(record.client).name;
     }
    }
    api.save();
   }
   selected=name==='Briefings'?record.id:'';seed={};if(name==='Plano de corte')plan=null;
  }
  api.committed(form);
  persist();show();
 }
 function updateFilter(target){
  if(target.id==='op-search')search=target.value;
  else if(target.id==='op-marker')marker=target.value;
  else return;
  const name=api.screen();
  view.querySelector('#op-list').innerHTML=name==='Orçamentos'?quotes():name==='Clientes'?clientRecords():list(name,filtered(name));
 }
 async function change(event){
  const t=event.target;
  if(t.id==='dashboard-year'){
   if(/^\d{4}$/.test(t.value))dashboardYear=t.value;
   show();view.querySelector('#dashboard-year')?.focus();return;
  }
  if(t.id==='agenda-team'){
   agendaTeam=t.value;
   show();view.querySelector('#agenda-team')?.focus();return;
  }
  if(t.id==='team-report-month'){
   if(validMonth(t.value))managementMonth=t.value;
   show();view.querySelector('#team-report-month')?.focus();return;
  }
  if(t.name==='detailBrief'&&api.screen()==='Detalhamentos'){
   detailBrief=t.value;show();view.querySelector('[name="detailBrief"]')?.focus();return;
  }
  if(t.dataset.clientStage&&api.screen()==='Clientes'){
   const client=activeClients().find(item=>item.id===t.dataset.clientStage&&(!scope||item.id===scope.clientId));
   if(!client||!pipeline.includes(t.value)||clientStage(client)===t.value)return;
   client.stage=t.value;
   persist();
   if(!feedback)feedback=client.name+' agora está em '+t.value+'.';
   show();
   const control=Array.from(view.querySelectorAll('[data-client-stage]')).find(select=>select.dataset.clientStage===client.id);
   (control??view.querySelector('#op-marker'))?.focus();
   return;
  }
  if(t.dataset.productionStage&&api.screen()==='Produção'){
   const job=visibleRecords('jobs').find(record=>record.id===t.dataset.productionStage);
   if(!job||!stages.includes(t.value)||job.stage===t.value)return;
   const previous={...job};
   job.stage=t.value;
   updateCompletion(job,previous);
   const project=withQuote(job);
   if(job.stage==='Concluído'&&project)job.completedTeamRooms=approvedTeamRooms(project).map(room=>room.key);
   else if(project&&job.completedTeamRooms?.length===approvedTeamRooms(project).length)delete job.completedTeamRooms;
   const editor=Array.from(view.querySelectorAll('form[data-op-form="Produção"]')).find(form=>form.dataset.record===job.id);
   if(editor){editor.elements.stage.value=job.stage;editor.elements.completedOn.value=job.completedOn||'';}
   if(persist()){
    if(job.stage==='Concluído'){productionView='completed';search='';marker='';}
    feedback=job.stage==='Concluído'?'Projeto movido para Projetos finalizados.':'Status atualizado para '+job.stage+'.';
   }
   show();
   const control=Array.from(view.querySelectorAll('[data-production-stage]')).find(select=>select.dataset.productionStage===job.id);
   (control??view.querySelector('#op-marker'))?.focus();
   return;
  }
  if(t.dataset.qstatus){
   const project=api.projects().find(p=>p.id===t.dataset.qstatus);
   if(!project||!statuses.includes(t.value)||project.status===t.value)return;
   if(project.roomApprovals?.length)return;
   if(t.value==='Aprovado'&&quoteRooms(project).length>1){
    approvalEditor=project.id;
    show();view.querySelector('form[data-op-form="approve-rooms"] input')?.focus();return;
   }
   if(t.value==='Aprovado'&&!validDeliveryDays(project.deliveryDays)){
    feedback='Informe o prazo em dias úteis no Resumo do orçamento antes de aprovar.';
    show();return;
   }
   if(t.value==='Aprovado'){
    const quote=api.result(project);
    const sale=[quote.error?undefined:quote.sale,project.lastProposalSale].find(Number.isFinite);
    if(sale===undefined){
     feedback='Calcule o valor de venda antes de aprovar. '+(quote.error||'');
     show();return;
    }
    project.approvedOn||=todayInBrazil();
    project.approvedSale=sale;
   }else{
    delete project.approvedOn;
    delete project.approvedSale;
   }
   project.status=t.value;
   api.save();show();return;
  }
  if(t.id!=='op-restore'||!t.files[0])return;
  try{
   const b=JSON.parse(await t.files[0].text());
   const fields=Object.keys(blank()).filter(k=>k!=='settings');
   const validRecords=records=>Array.isArray(records)&&records.every(r=>r&&typeof r.id==='string'&&r.id)
    &&new Set(records.map(r=>r.id)).size===records.length;
   if(b.format!=='oficina-v1'||!validRecords(b.projects)||!b.projects.every(p=>p.payment&&typeof p.payment==='object'&&validRecords(p.items))
     ||!fields.every(k=>validRecords(b.operations?.[k]))||!b.operations.settings||typeof b.operations.settings!=='object')throw Error();
   if(!await api.confirmAction({title:'Restaurar backup',message:'O backup selecionado substituirá os registros deste navegador.',button:'Restaurar backup'}))return;
   state={...b.operations,settings:{...blank().settings,...b.operations.settings}};
   reset();cutOptions=state.settings.cutOptions||{width:2750,height:1850,gap:4,rotate:true};
   const projectsSaved=api.restore(b.projects), operationsSaved=persist();
   feedback=projectsSaved&&operationsSaved?'Backup restaurado.':'Backup carregado, mas o navegador não conseguiu gravar todos os dados.';
  }catch{feedback='Arquivo inválido. Selecione um backup completo da Oficina.';}
  show();
 }
 function hydrate(next){
  state={...blank(),...next};
  cutOptions=state.settings.cutOptions||{width:2750,height:1850,gap:4,rotate:true};
  scope=scope?api.allProjects().find(record=>record.id===scope.id&&!record.deletedAt)||null:null;
  if(stockSelection){
   const item=stockItem(stockSelection.id);
   stockSelection=item?{...item,stockOut:stockSelection.stockOut}:null;
  }
  try{localStorage.setItem(key,JSON.stringify(state));}catch{/* hosted copy is available */}
 }
 return {render,updateMovementFields,productionClientName,productionJob,productionForm,showProductionSection,updateProductionScope,approvedTotal,teamFields,reset,persist,hydrate,lookupCep,stockCatalog,stockItem,stockSeed,snapshot:()=>state,
 teamDailyRate:team=>state.settings.teamDailyRates?.[team],
 paymentRate:key=>state.settings.paymentRates?.[key],
 setPaymentRate:(key,rate)=>{(state.settings.paymentRates??={})[key]=rate;persist();},saveCutOptions,pricingOverrides,contextId,click,submit,updateFilter,change,clientPicker,clientById,connections,action,defaults:()=>Object.fromEntries(pricingKeys.map(k=>[k,state.settings[k]??blank().settings[k]]))};
}

