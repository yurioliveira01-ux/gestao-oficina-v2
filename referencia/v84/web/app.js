import {estimatedMaterialCosts,hasProjectApproval,materialCategory,materialLabels,projectFinances,setManualMaterialCost,stockMaterialCategory} from './project-finances.mjs?v=iluminacao-estoque';
import {newestFirst} from './creation-order.mjs';
import {formatDay,projectDelivery,todayInBrazil,validDeliveryDays} from './delivery.mjs?v=aprovar-ambientes';
import {paymentMethods,maxInstallments,hasFee,extraPaymentMethods,paymentPreset} from './payment-mix.mjs';
import {sharedWorkspace} from './workspace.mjs?v=sync-stability';
import {sections,operations} from './operations.js?v=motivo-estoque';
import {debitRate,creditRates,cents,itemTotal,quote,quoteRooms,normalizeName} from './model.mjs?v=valor-final';
const key = 'oficina-orcamentos-v1';
const $ = sel => document.querySelector(sel);
const money = n => Number.isFinite(n) ? n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}) : '—';
const percent = n => Number.isFinite(n) ? n.toLocaleString('pt-BR',{style:'percent',maximumFractionDigits:2}) : '—';
const h = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm = v => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const quoteTools = ['Mão de obra','Despesas'];
const financeMenu = [['Financeiro','Fluxo de caixa'],['Precificação','Precificação'],['Cartão e boleto','Cartão de crédito e boleto']];
const financeScreens = new Set(financeMenu.map(([key])=>key));
const mainMenu = [...sections.slice(0,7),...quoteTools,...sections.slice(7)];
function financeNavigation(){
 return `<nav class="bar" aria-label="Seções do Financeiro">${financeMenu.map(([key,label])=>
  `<button type="button" class="secondary" data-go="${key}" aria-current="${key===screen?'page':'false'}">${label}</button>`).join('')}</nav>`;
}
const titles = {'Despesas':'Resumo financeiro do projeto','Resumo':'Orçamentos / Resumo do projeto','Catálogos':'Estoque / Catálogos','Precificação':'Financeiro / Precificação','Cartão e boleto':'Financeiro / Cartão de crédito e boleto'};
let projects;
try { projects = JSON.parse(localStorage.getItem(key)); } catch { /* inicia sem registros */ }
function createProject(){
 return {id:crypto.randomUUID(),createdAt:new Date().toISOString(),name:'',client:'',number:'',mode:'Multiplicador',items:[],payment:{tax:'',referral:0,seller:0,multiplier:3,margin:0,discount:0,cardShare:0,cardRate:0,finance:0,installments:1,grace:30}};
}
if(!Array.isArray(projects)) projects=[createProject()];
const activeProjects=()=>newestFirst(projects.filter(p=>!p.deletedAt),{legacyNewestFirst:true});
let project=activeProjects()[0], screen='Painel', data, loadFailed=false;
let category='stock', catalogGroup='', query='', page=0;
let productionCardId='',productionExpense='';
let editingRooms=false, activeRoom='', showCatalog=false,showExpenseCatalog=false;
const view=$('#view');
const editedForms=new WeakSet();

function save(){
 sync.changed();
 try {localStorage.setItem(key,JSON.stringify(projects));return true;}
 catch {$('#saved').textContent='Armazenamento indisponível. Baixe uma cópia do orçamento.';return false;}
}
const selectableProjects=()=>screen==='Despesas'?activeProjects().filter(hasProjectApproval):activeProjects();
function projectPicker(){
 const options=selectableProjects().map((p,i)=>`<option value="${h(p.id)}" ${p===project?'selected':''}>${h(p.name||p.client||'Orçamento '+(i+1))}</option>`).join('');
 return `<label for="projects">Orçamento do projeto</label><select id="projects">${options}</select>`;
}
const result=()=>quote(project,data?.rates);
const field=(label,key,value,{type='number',min=0,max=100,step='0.01',options}={})=>`<div><label for="f-${key}">${label}</label>${options ? `<select id="f-${key}" data-key="${key}">${options.map(n=>`<option value="${n}" ${n===value?'selected':''}>${n}</option>`).join('')}</select>` : `<input id="f-${key}" data-key="${key}" type="${type}" ${type==='number'?`min="${min}" max="${max}" step="${step}"`:''} value="${h(value)}">`}</div>`;
const card=(title,body)=>`<section class="card"><h2>${title}</h2>${body}</section>`;
const fieldGroup=(...fields)=>`<div class="fields">${fields.join('')}</div>`;
const metrics=values=>`<div class="metrics">${values.map(([label,value])=>`<div class="metric"><span>${label}</span><b>${value}</b></div>`).join('')}</div>`;
const breakdown=values=>`<div class="scroll"><table><tbody>${values.map(([label,value])=>`<tr><td>${label}</td><td class="right total">${value}</td></tr>`).join('')}</tbody></table></div>`;
const pf=(label,key,extra)=>field(label,key,project.payment[key],extra);
const multiplierField=()=>pf('Multiplicador do custo (×)','multiplier',{min:0.01,max:1000});
const modes=['Multiplicador','Tradicional','3× materiais','Estimado','Valor definido'];
const modeField=()=>`<label>Modo de orçamento<select id="quote-mode">${modes.map(mode=>`<option ${mode===(project.mode||'Tradicional')?'selected':''}>${mode}</option>`).join('')}</select></label>`;
function confirmAction({title,message,button}){
 const dialog=$('#confirm-action');
 $('#confirm-title').textContent=title;
 $('#confirm-message').textContent=message;
 $('#confirm-button').textContent=button;
 dialog.returnValue='cancel';
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true});
  dialog.showModal();
 });
}
const ops=operations({h,money,card,metrics,breakdown,view,confirmAction,onChange:()=>sync.changed(),screen:()=>screen,inProductionCard:()=>Boolean(productionCardId),projects:activeProjects,allProjects:()=>projects,
 changedProjects:()=>{if(!project||project.deletedAt)project=activeProjects()[0];editingRooms=false;return save();},
 result:(p,options)=>quote(p,data?.rates,options),save,render,
 choosePayment,
 editRooms:p=>openRooms(p),
 go:(target,p)=>{if(p)project=p;editingRooms=false;screen=target;render();},
 useStock:(p,seed)=>openRooms(p,seed),
 newProject:seed=>newProject(seed),
 openProject:p=>{project=p;editingRooms=false;screen='Resumo';render();},
 restore:newProjects=>{projects=newProjects;project=activeProjects()[0];editingRooms=false;return save();},
 openProductionCard(job,p){
  productionCardId=job.id;productionExpense='';editingRooms=false;showExpenseCatalog=false;
  if(p)project=p;
  screen='Produção';ops.showProductionSection(screen,p);render();
 },
 createProductionQuote(name){
  const created=createProject();
  Object.assign(created.payment,ops.defaults());
  created.pricingOverrides={};
  created.name=name;
  projects.unshift(created);
  return created;
 },
 committed:form=>editedForms.delete(form)
});
function newProject(seed={}){
 project=createProject();
 Object.assign(project.payment,ops.defaults());
 project.pricingOverrides={};
 Object.assign(project,seed);
 projects.unshift(project);save();openRooms(project);return project;
}
const commissionLabel=(label,key)=>label+(project.payment[key]?' · '+h(project.payment[key]):'');
function deliveryFields(){
 const approved=project.status==='Aprovado'&&!project.roomApprovals?.length;
 const estimate=projectDelivery(project);
 return `<label>Prazo de entrega (dias úteis)<input id="delivery-days" type="number" min="1" max="3650" step="1" value="${h(project.deliveryDays)}"></label>
 ${approved?`<label>Data da aprovação<input id="delivery-approval" type="date" max="${todayInBrazil()}" value="${h(project.approvedOn)}"></label>`:''}
 ${estimate?`<p class="fine">Previsão de entrega: <strong>${formatDay(estimate)}</strong></p>`:''}
 ${!project.deliveryDays&&project.delivery?`<p class="fine">Prazo anterior: ${h(project.delivery)}</p>`:''}`;
}
const quoteDescription=()=>`<label for="quote-description">Descrição do orçamento<textarea id="quote-description" rows="4" maxlength="4000" placeholder="Descreva o que está incluído na proposta">${h(project.description)}</textarea></label>`;
function summary(){
 const quoteResult=result();
 const rooms=quoteRooms(project,quoteResult.sale,quoteResult.roomPricing);
 const roomTable=rooms.length?breakdown(rooms.map(room=>[h(room.name),money(room.sale)])):'<p class="fine">Adicione os ambientes deste cliente.</p>';
 const roomList=card('Ambientes deste orçamento',`<div id="roomTotals">${roomTable}</div><form id="room-form" class="form-footer"><label class="room-field">Nome do ambiente<input name="room" placeholder="Ex. Cozinha" required maxlength="80"></label><button>Adicionar ambiente</button></form>`);
 const q=result();
 const mode=project.mode||'Tradicional';
 const modeChoice=modeField();
 const offerFields=mode==='Estimado'?fieldGroup(field('Área estimada (m²)','area',project.area,{max:100000}),field('Preço estimado por m²','meter',project.meter,{max:10000000})):mode==='Valor definido'?field('Valor da proposta (R$)','fixedPrice',project.fixedPrice,{max:100000000}):'';
 const quoteNavigation=card(h(project.name||'Orçamento'),`<div class="bar"><button class="secondary" data-go="Orçamentos">Voltar à carteira</button>
  <div>${ops.action('room-editor','Editar ambientes',project)} ${hasProjectApproval(project)?ops.action('financial-summary','Resumo financeiro do projeto',project):''} ${ops.action('proposal','Forma de pagamento e PDF',project)}</div></div>`);
 return quoteNavigation+ops.connections(project)+card('Modo de orçamento',modeChoice+offerFields)+card('Preço do orçamento',`<div id="quoteMetrics">${metrics([['Preço sugerido',money(q.suggested)],['Valor final da venda',money(q.sale)],['Lucro estimado',money(q.profit)]])}</div><button type="button" class="secondary" data-quote-adjust="discount">Ajustar valor da venda</button><div class="alert" id="summaryAlert">${h(q.error || (q.profit<0?'O preço gera prejuízo.':(!project.mode||project.mode==='Tradicional')&&q.margin+1e-8<project.payment.margin/100?'Margem após desconto abaixo da meta.':''))}</div>`)+
 card('Dados do projeto',fieldGroup(...[['Nome do orçamento','name'],['Cliente','client'],['Nº do orçamento','number']].map(([l,k])=>field(l,k,project[k],{type:'text'})),ops.clientPicker(project))+quoteDescription())+
 roomList+card('Equipe e agenda',ops.teamFields(project))+card('Condições da proposta',fieldGroup(...[['Condições de pagamento','terms'],['Validade','validity']].map(([l,k])=>field(l,k,project[k],{type:'text'})),deliveryFields()))+
 `<div class="twocol" id="summaryTotals"><div>${card('Custos do projeto',breakdown([...Object.entries(q.totals).map(([k,v])=>[k,money(v)]),['Custo total',money(q.cost)]]))+card('Custo presumido dos materiais',materialBreakdown(project.items))}</div>${card('Composição da venda',breakdown([['Imposto',money(q.tax)],[commissionLabel('Comissão do vendedor','sellerName'),money(q.seller)],[commissionLabel('Comissão de indicação','referralName'),money(q.referral)],['Taxa de cartão',money(q.card)],['Retenção Santander',money(q.bank)],['Desconto do projeto',money(q.discountAmount)],['Margem após desconto',percent(q.margin)],['Preço mínimo sem lucro',money(q.minimum)]]))}</div>`;
}
function pricing(){
 const q=result();
 return card('Tributos, comissões e multiplicador',fieldGroup(pf('Alíquota efetiva de imposto (%)','tax'),pf('Comissão do vendedor (%)','seller'),pf('Comissão de indicação (%)','referral'),multiplierField(),pf('Desconto comercial (%)','discount'))+'<p class="fine">Os padrões são definidos no Financeiro. Alterar o multiplicador ativa a precificação por custo total neste orçamento.</p><button type="button" class="secondary" data-use-pricing>Usar padrões do Financeiro</button>')+
 card('Valores após desconto',`<div class="alert" id="priceMessage">${h(q.error)}</div><div id="priceDetails">${priceDetails(q)}</div>`);
}
const priceDetails=q=>breakdown([['Imposto',money(q.tax)],[commissionLabel('Comissão do vendedor','sellerName'),money(q.seller)],[commissionLabel('Comissão de indicação','referralName'),money(q.referral)],['Preço mínimo sem lucro',money(q.minimum)]]);
function payments(){
 const q=result();
 const editor=card('Composição do pagamento','<p>Configure entrada, saldo e parcelas por forma de pagamento.</p><button data-compose>Editar pagamento</button>');
 if(project.payment.composition)return editor+card('Pagamento deste orçamento',h(q.error)||mixedPaymentDetails(q)+payDetails(q));
 return editor+card('Cartão de crédito',fieldGroup(pf('Venda no cartão (%)','cardShare'),pf('Taxa da operação (%)','cardRate')))+
 card('Boleto / financiamento Santander',fieldGroup(pf('Venda financiada (%)','finance'),pf('Parcelas','installments',{options:Array.from({length:24},(_,i)=>i+1)}),pf('Carência (dias)','grace',{options:[30,60,90]}))+
 `<div class="alert" id="payMessage">${h(q.error)}</div><div id="payDetails">${payDetails(q)}</div><p class="fine">Referência da planilha Santander, vigência indicada 06/2025. O valor da parcela do cliente e o CET dependem do simulador do banco.</p>`)+
 `<section class="card"><details><summary>Ver tabela Santander de 1 a 24 parcelas</summary>${data ? `<div class="scroll"><table><thead><tr><th>Parcelas</th><th>30 dias</th><th>60 dias</th><th>90 dias</th></tr></thead><tbody>${data.rates.map((r,i)=>`<tr><td>${i+1}</td>${r.map(v=>`<td>${percent(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p>Tabela indisponível.</p>'}</details></section>`;
}
const proposalFragment='#proposta=';
const encodeProposal=value=>{
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 return btoa(Array.from(bytes,byte=>String.fromCharCode(byte)).join('')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
};
function readSharedProposal(){
 if(!location.hash.startsWith(proposalFragment))return null;
 const encoded=location.hash.slice(proposalFragment.length);
 history.replaceState(history.state,'',location.pathname+location.search);
 if(encoded.length>250000||!/^[\w-]+$/.test(encoded))return null;
 try{
  const raw=atob(encoded.replace(/-/g,'+').replace(/_/g,'/'));
  const value=JSON.parse(new TextDecoder().decode(Uint8Array.from(raw,c=>c.charCodeAt(0))));
  const {filename,document:doc}=value;
  if(typeof filename!=='string'||!/^proposta-[a-z0-9-]+\.pdf$/i.test(filename)
   ||typeof doc?.company!=='string'||typeof doc.project!=='string'||!Number.isFinite(doc.total)
   ||(doc.description!==undefined&&typeof doc.description!=='string')
   ||!Array.isArray(doc.details)||!doc.details.every(row=>Array.isArray(row)&&typeof row[0]==='string'&&(!row[1]||typeof row[1]==='string'))
   ||!Array.isArray(doc.rooms)||!doc.rooms.every(room=>typeof room?.name==='string'&&Number.isFinite(room.sale)))return null;
  return value;
 }catch{return null;}
}
let latestProposalUrl, latestProposalFile;
let previewVersion=0;
function closeProposalPreview(){
 const preview=$('#proposal-preview');
 preview.hidden=true;
 document.body.classList.remove('proposal-visible');
 $('#preview-trigger')?.focus();
}
async function showProposalPreview({filename,document:proposal}){
 const version=++previewVersion;
 const preview=$('#proposal-preview');
 const link=$('#proposal-download');
 if(latestProposalUrl)URL.revokeObjectURL(latestProposalUrl);
 latestProposalUrl=undefined;
 latestProposalFile=undefined;
 link.hidden=true;
 link.removeAttribute('href');
 $('#pdf-download-status').textContent='Preparando o arquivo para download…';
 $('#proposal-sheet').innerHTML=`
  <header class="proposal-brand"><p>${h(proposal.company)}</p><h1>Proposta comercial</h1></header>
  <h2>${h(proposal.project)}</h2>
  <dl>${proposal.details.filter(([,value])=>value).map(([label,value])=>`<div><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>
  ${proposal.description?`<section><h3>Descrição do orçamento</h3><p style="white-space:pre-wrap;overflow-wrap:anywhere">${h(proposal.description)}</p></section>`:''}
  <table><thead><tr><th>Ambiente</th><th>Valor final</th></tr></thead><tbody>${proposal.rooms.map(room=>`<tr><td>${h(room.name)}</td><td>${money(room.sale)}</td></tr>`).join('')}</tbody></table>
  <p class="proposal-total"><strong>Total da proposta</strong><strong>${money(proposal.total)}</strong></p>`;
 preview.hidden=false;
 document.body.classList.add('proposal-visible');
 const standalone=$('#proposal-standalone');
 const externalUrl=new URL(location.pathname,location.origin);
 externalUrl.hash=proposalFragment+encodeProposal({filename,document:proposal});
 standalone.href=externalUrl.href;
 $('#proposal-browser-address').value=externalUrl.href;
 $('#proposal-browser-address').hidden=true;
 $('#proposal-browser-feedback').textContent='';
 $('#proposal-print').focus();
 try{
  const {createProposalPdf}=await import('./proposal-pdf.mjs?v=descricao-pdf');
  const bytes=await createProposalPdf(proposal);
  if(version!==previewVersion)return;
  latestProposalFile=new Blob([bytes],{type:'application/pdf'});
  latestProposalUrl=URL.createObjectURL(latestProposalFile);
  link.href=latestProposalUrl;
  link.download=filename;
  link.hidden=false;
  $('#pdf-download-status').textContent='';
 }catch{
  if(version===previewVersion)$('#pdf-download-status').textContent='O download direto está indisponível. Use Imprimir / salvar em PDF.';
 }
}
$('#proposal-download').addEventListener('click',async event=>{
 if(typeof window.showSaveFilePicker!=='function'||window.self!==window.top||!latestProposalFile)return;
 event.preventDefault();
 const link=event.currentTarget,file=latestProposalFile;
 try{
  const handle=await window.showSaveFilePicker({suggestedName:link.download,types:[{description:'Documento PDF',accept:{'application/pdf':['.pdf']}}]});
  const stream=await handle.createWritable();
  await stream.write(file);await stream.close();
  $('#pdf-download-status').textContent='PDF salvo.';
 }catch(error){
  if(error.name==='AbortError')return;
  $('#pdf-download-status').textContent='O navegador bloqueou a gravação. Abra a proposta no Chrome ou Edge, ou use Imprimir / salvar em PDF.';
 }
});
$('#proposal-copy').addEventListener('click',async()=>{
 const field=$('#proposal-browser-address');
 try{
  await navigator.clipboard.writeText(field.value);
  $('#proposal-browser-feedback').textContent='Link copiado. Cole na barra de endereços do Chrome ou Edge.';
 }catch{
  field.hidden=false;field.focus();field.select();
  $('#proposal-browser-feedback').textContent='Copie o endereço selecionado e cole na barra de endereços do Chrome ou Edge.';
 }
});
$('#proposal-print').addEventListener('click',()=>window.print());
$('#proposal-return').addEventListener('click',closeProposalPreview);
function choosePayment(p,generate){
 const dialog=$('#proposal-payment');
 const form=dialog.querySelector('form');
 const old=p.payment;
 const mixRoot=form.querySelector('#proposal-mix');
 const mixRows=form.querySelector('#proposal-mix-lines');
 const mixSummary=form.querySelector('#proposal-mix-summary');
 const addLine=form.querySelector('#proposal-add-line');
 const chequeField=form.querySelector('#proposal-cheque-field');
 const submitButton=form.querySelector('button[type=submit]');
 submitButton.textContent=generate?'Aplicar e visualizar proposta':'Salvar pagamento';
 const options=(entries,selected)=>entries.map(([value,label])=>`<option value="${value}" ${String(value)===String(selected)?'selected':''}>${label}</option>`).join('');
 const numbers=count=>Array.from({length:count},(_,i)=>[i+1,i+1]);
 function lookupPart(line){
  if(!hasFee(line.method))return 0;
  const {method,installments,grace}=line;
  const key=method==='santander'?`santander:${installments}:${grace}`:method==='debito'?'maquina:debito':`maquina:cartao:${installments}`;
  const saved=ops.paymentRate(key);
  if(Number.isFinite(saved))return saved;
  if(method==='debito')return debitRate;
  if(method==='cartao')return creditRates[installments-1];
  const reference=data?.rates?.[installments-1]?.[[30,60,90].indexOf(grace)];
  return Number.isFinite(reference)?cents(reference*100):null;
 }
 let lines=old.method==='misto'&&Array.isArray(old.composition)?structuredClone(old.composition):paymentPreset('misto');
 if(!old.composition||old.method!=='misto')lines.forEach(line=>{line.rate=lookupPart(line);});
 const composition=()=>chosen()==='misto'?lines:paymentPreset(chosen(),Number(form.elements.cheque.value));
 function drawLines(){
  mixRows.innerHTML=lines.map((line,i)=>`<fieldset class="payment-part" data-part="${i}"><legend>Parte ${i+1}</legend>
   <div class="fields">
    <label>Forma de pagamento<select data-part-key="method">${options(Object.entries(paymentMethods),line.method)}</select></label>
    <label>Como definir o valor<select data-part-key="unit">${options([['percent','Percentual do total'],['amount','Valor em reais'],['balance','Saldo restante']],line.unit)}</select></label>
    ${line.unit==='balance'?'':`<label>${line.unit==='percent'?'Percentual (%)':'Valor (R$)'}<input data-part-key="value" type="number" min="0.01" ${line.unit==='percent'?'max="100"':''} step="0.01" value="${h(line.value)}" required></label>`}
    ${maxInstallments[line.method]?`<label>Parcelas<select data-part-key="installments">${options(numbers(maxInstallments[line.method]),line.installments)}</select></label>`:''}
    ${line.method==='santander'?`<label>Carência em dias<select data-part-key="grace">${options([30,60,90].map(n=>[n,n]),line.grace)}</select></label>`:''}
    ${hasFee(line.method)?`<label>Taxa da operação (%)<input data-part-key="rate" type="number" min="0" max="99.99" step="0.01" value="${h(line.rate)}" required></label>`:''}
   </div><button type="button" class="secondary" data-remove-part ${lines.length===1?'disabled':''}>Remover parte ${i+1}</button>
  </fieldset>`).join('');
  addLine.disabled=lines.length>=12;
 }
 function showMixSummary(){
  const parts=composition();
  const q=quote({...p,payment:{...p.payment,composition:parts}},data?.rates);
  const exact=parts.every(line=>line.unit==='amount');
  mixSummary.innerHTML=q.error?h(q.error):`<strong>Total da proposta: ${money(q.sale)}</strong>${mixedPaymentDetails(q)}${exact?`<small>Os valores em reais definem o total final sem desconto adicional. Preço sugerido: ${money(q.suggested)}.</small>`:''}${q.profit<0?'<p class="alert">Esta condição gera prejuízo.</p>':''}`;
 }
 mixRows.oninput=event=>{
  const key=event.target.dataset.partKey;
  if(!['value','rate'].includes(key))return;
  const line=lines[Number(event.target.closest('[data-part]').dataset.part)];
  line[key]=event.target.value===''?null:Number(event.target.value);
  showMixSummary();
 };
 mixRows.onchange=event=>{
  if(event.target.tagName!=='SELECT')return;
  const key=event.target.dataset.partKey;
  const i=Number(event.target.closest('[data-part]').dataset.part);
  const line=lines[i];
  line[key]=['grace','installments'].includes(key)?Number(event.target.value):event.target.value;
  if(key==='method')line.installments=1;
  if(key==='unit')line.value=line.unit==='balance'?0:null;
  if(['method','installments','grace'].includes(key))line.rate=lookupPart(line);
  drawLines();
  mixRows.querySelector(`[data-part="${i}"] [data-part-key="${key}"]`)?.focus();
  showMixSummary();
 };
 mixRows.onclick=event=>{
  const button=event.target.closest('[data-remove-part]');
  if(!button||lines.length<2)return;
  lines.splice(Number(button.closest('[data-part]').dataset.part),1);
  drawLines();
  addLine.focus();
  showMixSummary();
 };
 addLine.onclick=()=>{
  if(lines.length>=12)return;
  lines.push({method:'vista',unit:lines.some(line=>line.unit==='balance')?'amount':'balance',value:null,installments:1,grace:30,rate:0});
  drawLines();
  mixRows.lastElementChild.querySelector('select').focus();
  showMixSummary();
 };
 let editedRate=false;
 const bankPlan=()=>form.elements.installments.value+':'+form.elements.grace.value;
 const cardPlan=()=>form.elements.installments.value;
 const chosen=()=>form.elements.method.value;
 const label=()=>chosen()==='santander'?'santander:'+bankPlan():chosen()==='debito'?'debito':'cartao:'+cardPlan();
 form.elements.rate.oninput=()=>{editedRate=true;};
 const lookup=()=>{
  const rateKey=label();
  const saved=ops.paymentRate(chosen()==='cartao'||chosen()==='debito'?'maquina:'+rateKey:rateKey);
  if(Number.isFinite(saved))return [saved,'Taxa cadastrada pela Oficina para este plano.'];
  const cardRate=chosen()==='debito'?debitRate:chosen()==='cartao'?creditRates[Number(cardPlan())-1]:undefined;
  if(Number.isFinite(cardRate))return [cardRate,'Taxa da maquininha informada pela Oficina.'];
  if(chosen()==='cartao'&&old.cardShare&&Number(form.elements.installments.value)===(old.cardInstallments||1)){
   return [old.cardRate,'Taxa de cartão utilizada neste orçamento. Confira antes de gerar.'];
  }
  if(chosen()==='santander'){
   const reference=data?.rates?.[Number(form.elements.installments.value)-1]?.[[30,60,90].indexOf(Number(form.elements.grace.value))];
   if(Number.isFinite(reference))return [cents(reference*100),'Referência Santander de 06/2025. Confira com o lojista e atualize se precisar.'];
  }
  return ['', 'Informe a taxa total da operação para este plano.'];
 };
 form.reset();
 form.elements.method.value=old.method||(old.finance&&old.cardShare?'atual':old.finance?'santander':old.cardShare?'cartao':'vista');
 form.elements.installments.value=old.method==='cartao'?(old.cardInstallments||1):old.installments;
 form.elements.grace.value=old.grace;
 form.elements.cheque.value=old.method==='cheque'?old.composition?.[0]?.installments??1:1;
 form.elements.cheque.onchange=showMixSummary;
 const table=form.querySelector('#proposal-rate-fields');
 function refresh(){
  const method=chosen(), payable=['cartao','debito','santander'].includes(method);
  const mixed=Object.hasOwn(extraPaymentMethods,method);
  table.hidden=!payable;
  table.querySelectorAll('input,select').forEach(input=>{input.disabled=!payable;});
  mixRoot.hidden=!mixed;
  mixRows.hidden=addLine.hidden=method!=='misto';
  if(method==='misto')drawLines();else mixRows.replaceChildren();
  chequeField.hidden=method!=='cheque';
  if(mixed)showMixSummary();
  form.querySelector('#proposal-installments-field').hidden=method==='debito';
  form.querySelector('#proposal-grace-field').hidden=method!=='santander';
  const [rate,note]=lookup();
  editedRate=false;
  form.elements.rate.required=payable;
  form.elements.rate.value=payable?rate:'';
  form.querySelector('#proposal-rate-note').textContent=payable?note:
   mixed?'As taxas se aplicam apenas ao valor de cada operação. Cheque, entrada e entrega via Pix não têm taxa cadastrada.':method==='atual'?'Mantém a composição configurada em Cartão e boleto.':'Pagamento integral à vista, sem taxa de cartão ou Santander.';
 }
 form.elements.method.onchange=()=>{
  const method=chosen();
  form.elements.installments.value=method==='cartao'?(old.cardInstallments||1):old.installments;
  form.elements.share.value=['cartao','debito'].includes(method)?(old.cardShare||100):method==='santander'?(old.finance||100):100;
  refresh();
 };
 form.elements.installments.onchange=refresh;
 form.elements.grace.onchange=refresh;
 form.elements.method.onchange();
 form.querySelector('#proposal-error').textContent='';
 form.onsubmit=event=>{
  event.preventDefault();
  const submit=event.submitter||form.querySelector('button[type=submit]');
  if(submit.disabled)return;
  const method=chosen(), rate=Number(form.elements.rate.value), share=Number(form.elements.share.value);
  const installments=Number(form.elements.installments.value), grace=Number(form.elements.grace.value);
  const payment={...old};
  if(Object.hasOwn(extraPaymentMethods,method)){
   Object.assign(payment,{method,composition:structuredClone(composition()),cardShare:0,finance:0});
  }else if(method!=='atual'){
   delete payment.composition;
   Object.assign(payment,{method,cardShare:['cartao','debito'].includes(method)?share:0,finance:method==='santander'?share:0});
   if(method==='cartao'||method==='debito')Object.assign(payment,{cardRate:rate,cardInstallments:method==='debito'?1:installments});
   if(method==='santander')Object.assign(payment,{installments,grace,santanderRate:{plan:bankPlan(),rate}});
  }
  const q=quote({...p,payment},data?.rates);
  if(q.error){form.querySelector('#proposal-error').textContent=q.error;return;}
  const rateKey=editedRate&&['cartao','debito','santander'].includes(method)?(method==='santander'?label():'maquina:'+label()):null;
  try{
   const proposal=generate?.({...p,payment},q);
   p.payment=payment;
   if(proposal&&Number.isFinite(q.sale))p.lastProposalSale=q.sale;
   if(rateKey)ops.setPaymentRate(rateKey,rate);
   save();
   dialog.close();
   render();
   if(!proposal)return;
   const opener=Array.from(view.querySelectorAll('[data-op="proposal"]')).find(button=>button.dataset.id===p.id);
   if(opener)opener.id='preview-trigger';
   void showProposalPreview(proposal);
  }catch(error){
   form.querySelector('#proposal-error').textContent=error.message?.startsWith('Lance custos')?error.message:'Não foi possível preparar a proposta. Tente novamente.';
  }
 };
 dialog.showModal();
}
const mixedPaymentDetails=q=>q.paymentParts?breakdown(q.paymentParts.filter(part=>part.amount>0).map(part=>[paymentMethods[part.method]+(part.installments>1?` · ${part.installments}×`: ''),money(part.amount)])):'';
const payDetails=q=>breakdown([...(q.paymentParts?[]:[['Retenção do plano',percent(q.retention)]]),['Valor financiado',money(q.funded)],['Custo Santander',money(q.bank)],['Custo do cartão',money(q.card)]]);
const expenseTypes={'hora-extra':['Hora extra','hora'],alimentacao:['Alimentação','unidade'],material:['Material extra','unidade']};
function expenseTypeInput(item){
 return `<select aria-label="Tipo de despesa" data-col="expenseType">
  ${expenseTypes[item.expenseType]?'':'<option value="" disabled selected>Classificar</option>'}
  <optgroup label="Equipe">${['hora-extra','alimentacao'].map(key=>expenseTypeOption(item,key)).join('')}</optgroup>
  <optgroup label="Materiais">${expenseTypeOption(item,'material')}</optgroup></select>`;
}
function expenseTypeOption(item,key){
 return `<option value="${key}" ${item.expenseType===key?'selected':''}>${expenseTypes[key][0]}</option>`;
}
function addItem(seed={}){
 const defaults=screen==='Mão de obra'?'hora':screen==='Despesas'?'serviço':'unidade';
 project.items.push({id:crypto.randomUUID(),createdAt:new Date().toISOString(),kind:['Mão de obra','Despesas'].includes(screen)?screen:'Materiais',room:screen!=='Despesas'&&project.rooms?.length===1?project.rooms[0]:'',name:'',unit:defaults,qty:1,cost:'',loss:0,...seed});
 save(); render();
}
const editableMaterialCosts=Object.keys(materialLabels).filter(key=>key!=='outros');
function materialBreakdown(items){
 const amounts=estimatedMaterialCosts(items,ops.stockItem);
 return breakdown(Object.entries(materialLabels).map(([key,label])=>[label,money(amounts[key])]));
}
function materialCategoryInput(item){
 const selected=materialCategory(item,item.stockId&&ops.stockItem(item.stockId));
 const categories=item.stockId?editableMaterialCosts:Object.keys(materialLabels);
 return `<select aria-label="Categoria do material" data-col="materialCategory">${categories.map(key=>`<option value="${key}" ${key===selected?'selected':''}>${materialLabels[key]}</option>`).join('')}</select>`;
}
function itemTable(list,columns){
 return list.length?`<div class="scroll"><table><thead><tr>${columns.map(([label])=>`<th>${label}</th>`).join('')}<th>Total</th><th></th></tr></thead><tbody>${list.map(item=>`<tr data-row="${h(item.id)}">${columns.map(([label,k])=>k==='expenseType'?`<td>${expenseTypeInput(item)}</td>`:k==='materialCategory'?`<td>${materialCategoryInput(item)}</td>`:`<td><input aria-label="${label}" data-col="${k}" ${k==='room'?'list="room-options"':''} ${k==='expenseDate'?'type="date"':['qty','cost','loss'].includes(k)?`type="number" min="0" step="any" ${k==='loss'?'max="100"':''}`:'type="text"'} value="${h(item[k])}"></td>`).join('')}<td class="right" data-line-total>${money(itemTotal(item))}</td><td><button class="rem" data-remove="${h(item.id)}" aria-label="Remover item">×</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="fine">Nenhum lançamento.</p>';
}
const costColumns=[['Descrição','name'],['Unidade','unit'],['Qtd.','qty'],['Custo unitário','cost']];
const lossColumn=['Perda (%)','loss'];
const financialTotals=()=>projectFinances(project,ops.approvedTotal(project),ops.teamDailyRate(project.team),ops.stockItem);
function financialOutcome(){
 const totals=financialTotals();
 const saleLabel=totals.manualSale?'Valor final da venda aprovada':totals.legacySale?'Valor do orçamento aprovado':project.status==='Parcialmente aprovado'?'Valor aprovado dos ambientes':'Valor da venda aprovada';
 return metrics([
  [saleLabel,money(totals.sale)],
  ['Custo de materiais considerado',money(totals.materials)],
  ['Custo de mão de obra',money(totals.labor)],
  ['Despesas extras',money(totals.extras)],
  ['Custo total do projeto',money(totals.cost)],
  ['Lucro do projeto',money(totals.profit)]
 ])+`<p class="fine">Lucro sobre os custos diretos, antes de impostos, comissões e taxas.${totals.legacySale?' Este orçamento foi aprovado antes do registro do valor fechado. O resumo usa o valor atual do orçamento.':''}</p>`;
}
function daysWorkedField(){
 return `<label>Dias trabalhados<input id="actual-days" type="number" min="0" max="3650" step="0.01" value="${h(project.actualFinances?.days)}"></label>`;
}
function projectFinanceSummary(){
 const totals=financialTotals();
 return card('Materiais e dias trabalhados',metrics([
  ['Equipe responsável',h(project.team||'Sem equipe')],
  ['Diária da equipe',money(totals.dailyRate)]
 ])+`<h3>Custos de materiais</h3>
  <p class="fine">${project.status==='Parcialmente aprovado'?'Os valores presumidos vêm dos ambientes aprovados.':'Os valores presumidos vêm do orçamento.'} Deixe o custo real em branco para usar o presumido. Informe 0 para registrar custo real zero.</p>
  <div class="scroll"><table><thead><tr><th>Categoria</th><th>Custo presumido</th><th>Custo real (R$)</th></tr></thead><tbody>
  ${editableMaterialCosts.map(key=>`<tr><th scope="row">${materialLabels[key]}</th><td>${money(totals.estimatedMaterials[key])}</td><td>
  <input aria-label="Custo real de ${materialLabels[key]}" type="number" min="0" step="0.01" data-actual-material="${key}" value="${h(totals.manualMaterials[key])}"></td></tr>`).join('')}
  <tr><th scope="row">Outros materiais</th><td>${money(totals.estimatedMaterials.outros)}</td><td>—</td></tr></tbody></table></div>
  <div class="fields">${daysWorkedField()}</div>
  <p class="fine">A mão de obra usa os dias trabalhados e a diária da equipe responsável. Informe zero se não houver dias a lançar.</p>
  ${totals.dailyRate===undefined?`<p class="fine">${project.team?'Sem referência de mão de obra cadastrada para esta equipe.':'Defina a equipe responsável no orçamento.'}</p>`:''}
  ${!Number.isFinite(totals.sale)?`<p class="fine">${project.status==='Aprovado'?'Este orçamento está aprovado, mas o valor da venda não pôde ser localizado. Confira o preço no Resumo do orçamento.':'O valor da venda aparece após a aprovação do orçamento.'}</p>`:''}`)+
  expenses()+card('Resultado do projeto','<div id="financial-outcome" aria-live="polite">'+financialOutcome()+'</div>');
}
const visibleExpenses=()=>project.items.filter(item=>item.kind==='Despesas'&&
 (!productionExpense||item.expenseType===productionExpense||(productionExpense==='gerais'&&!['material','hora-extra'].includes(item.expenseType))));
const expenseSubtotal=()=>cents(visibleExpenses().reduce((total,item)=>total+itemTotal(item),0));
function expenses(){
 const list=newestFirst(visibleExpenses());
 const client=ops.clientById(project.clientId)?.name||project.client;
 const title=[project.name||'Orçamento sem título',client].filter(Boolean).join(' · ');
 const addType=key=>`<button type="button" class="secondary" data-expense-add="${key}">${expenseTypes[key][0]}</button>`;
 const name=productionExpense==='material'?'Materiais extras':productionExpense==='hora-extra'?'Horas extras':'Despesas extras do projeto';
 return card(name,`<p>Projeto selecionado: <strong>${h(title)}</strong>${project.team?' · Equipe '+h(project.team):''}</p>
  <div class="fields">${!productionExpense||productionExpense==='hora-extra'||productionExpense==='gerais'?`<section><h3>Equipe</h3>${productionExpense==='gerais'?'':addType('hora-extra')} ${productionExpense==='hora-extra'?'':addType('alimentacao')}</section>`:''}
  ${!productionExpense||productionExpense==='material'?`<section><h3>Compra extra de materiais</h3>${addType('material')}
  <button type="button" class="secondary" data-expense-catalog aria-expanded="${showExpenseCatalog}">${showExpenseCatalog?'Fechar catálogo':'Buscar no catálogo ou estoque'}</button></section>`:''}</div>
  ${showExpenseCatalog?catalog():''}
  ${itemTable(list,[['Tipo','expenseType'],['Data','expenseDate'],...costColumns])}
  <div class="form-footer total">Subtotal <span id="subtotal">${money(expenseSubtotal())}</span></div>`);
}
const productionSections=[
 ['Produção','Cronograma e status'],['materials','Materiais'],['material','Materiais extras'],
 ['hora-extra','Horas extras'],['gerais','Outras despesas'],['Mão de obra','Mão de obra'],
 ['Resumo','Orçamento'],['Despesas','Resumo financeiro'],['Briefings','Briefings'],['Detalhamentos','Detalhamentos'],
 ['Clientes','Cliente'],['Estoque','Estoque'],['Financeiro','Financeiro'],['Pós-venda','Pós-venda']
];
function productionHeader(job,linkedProject){
 const current=productionExpense||(inRooms()?'materials':screen);
 return card(h(ops.productionClientName(job)),`<button type="button" class="secondary" data-production-close>Voltar aos projetos</button>
  ${linkedProject?`<nav class="bar" aria-label="Lançamentos do projeto">${productionSections.filter(([key])=>key!=='Despesas'||hasProjectApproval(linkedProject)).map(([key,label])=>
   `<button type="button" class="secondary" aria-current="${key===current?'page':'false'}" data-production-section="${key}">${label}</button>`).join('')}</nav>`
   :`<p>Vincule um orçamento abaixo para compartilhar os lançamentos com as outras abas.</p>${ops.action('create-production-quote','Criar orçamento vinculado',job)}`}`);
}
function productionOverview(job,linkedProject){
 return ops.productionForm(job.id)+(linkedProject?card('Dias trabalhados',daysWorkedField())+
  card('Datas da equipe',ops.teamFields(linkedProject)):'');
}
function items(){
 if(screen==='Despesas')return productionExpense?expenses():projectFinanceSummary();
 const list=newestFirst(project.items.filter(i=>i.kind===screen));
 const columns=[['Ambiente','room'],...costColumns];
 return `<datalist id="room-options">${quoteRooms(project).filter(room=>room.key).map(room=>`<option value="${h(room.name)}"></option>`).join('')}</datalist>`+
 card('Lançamentos',`<div class="bar"><div><button data-add>＋ Adicionar item</button></div></div>${itemTable(list,columns)}<div class="form-footer total">Subtotal <span id="subtotal">${money(result().totals[screen])}</span></div>`);
}
const inRooms=()=>screen==='Orçamentos'&&editingRooms;
function openRooms(p,material){
 project=p;screen='Orçamentos';editingRooms=true;
 const room=quoteRooms(project).find(room=>room.key);
 activeRoom=room?.key??'';
 showCatalog=false;ops.reset();
 if(material)addItem({...material,kind:'Materiais',room:room?.name??''});
 else render();
}
function activeRoomData(){
 const q=result();
 return quoteRooms(project,q.sale,q.roomPricing).find(room=>room.key===activeRoom);
}
function roomNumbers(){
 const q=result(),room=activeRoomData();
 const roomSales=quoteRooms(project,q.sale,q.roomPricing);
 return metrics([['Custo do ambiente',money(room?.cost)],['Venda do ambiente após desconto',money(room?.sale)],['Total do orçamento',money(q.sale)]])+
  (room?`<h3>Custo presumido dos materiais do ambiente</h3>`+materialBreakdown(room.items):'')+
  `<p class="alert">${h(q.error)}</p>`+
  breakdown([['Base após multiplicação',money(q.pricingBase)],['Imposto'+(project.payment.tax===''?' · a definir':' · '+percent(project.payment.tax/100)),money(q.tax)],[project.payment.finalPrice?'Ajuste pelo valor final':'Desconto do projeto · '+percent(project.payment.discount/100),money(q.discountAmount)],[commissionLabel('Comissão do vendedor','sellerName')+' · '+percent((project.payment.seller??0)/100),money(q.seller)],[commissionLabel('Comissão de indicação','referralName')+' · '+percent(project.payment.referral/100),money(q.referral)]])+(roomSales.length>1?breakdown(roomSales.map(r=>[h(r.name),money(r.sale)])):'');
}
function multiplierStatus(){
 return project.mode==='Multiplicador'
  ? 'Ativo. O app multiplica o custo total e depois embute imposto, comissões e taxas de pagamento.'
  : 'Este orçamento usa outro modo. Informe um valor ou clique em Aplicar multiplicador para mudar a precificação.';
}
function roomEditor(){
 const room=activeRoomData();
 const rooms=quoteRooms(project);
 const picker=`<div class="room-tabs" aria-label="Ambientes">${rooms.slice().reverse().map(r=>`<button class="secondary" data-room-tab="${h(r.key)}" aria-pressed="${r.key===activeRoom}">${h(r.name)}</button>`).join('')}</div>`;
 const addRoom=`<form id="room-form" class="form-footer"><label class="room-field">Nome do ambiente<input name="room" placeholder="Ex. Cozinha" required maxlength="80"></label><button>Adicionar ambiente</button></form>`;
 const settings=`<details><summary>Dados e precificação geral</summary>${modeField()}${fieldGroup(field('Nome do orçamento','name',project.name,{type:'text'}),ops.clientPicker(project),pf('Alíquota efetiva de imposto (%)','tax'),pf('Comissão de indicação (%)','referral'),pf('Desconto comercial (%)','discount'))}<button type="button" class="secondary" data-use-pricing>Usar padrões do Financeiro</button></details>`;
 const back=`<div class="bar"><strong>${h(project.name||'Orçamento')} · ${h(ops.clientById(project.clientId)?.name||project.client||'Sem cliente')}</strong><div><button class="secondary" data-go="Orçamentos">Voltar à carteira</button> <button class="secondary" data-go="Resumo">Resumo do projeto</button> ${hasProjectApproval(project)?ops.action('financial-summary','Resumo financeiro do projeto',project):''} ${ops.action('proposal','Forma de pagamento e PDF',project)}</div></div>`;
 const notes=room?.key?`<label for="room-notes">Observações do ambiente</label><textarea id="room-notes" rows="3" placeholder="Ex. Acabamento, medidas ou detalhes de instalação">${h(project.roomNotes?.[room.key])}</textarea>`:'';
 const price=room?.key&&(!project.mode||project.mode==='Tradicional')?`<label for="room-price">Preço definido do ambiente antes do desconto (R$)</label><input id="room-price" type="number" min="0" max="100000000" step="0.01" value="${h(project.roomPrices?.[room.key])}"><p class="fine">Deixe em branco para calcular com a margem padrão.</p>`:'';
 const adjustments=`<div class="quote-adjustments"><button type="button" class="secondary" data-quote-adjust="commissions">Comissões</button><button type="button" class="secondary" data-quote-adjust="tax">Imposto</button><button type="button" class="secondary" data-quote-adjust="discount">Ajustar valor da venda</button></div>`;
 const multiplierControls=`<div class="multiplier-control">${multiplierField()}<button type="button" class="secondary" data-enable-multiplier>Aplicar multiplicador</button><p class="fine" id="multiplier-status">${multiplierStatus()}</p></div>`;
 return card('Ambientes do orçamento',back+quoteDescription()+ops.teamFields(project)+multiplierControls+adjustments+picker+addRoom+settings+`<div id="room-numbers">${roomNumbers()}</div>`)+
  (room?card(h(room.name),notes+price+`<div class="bar"><div><button type="button" data-room-catalog aria-expanded="${showCatalog}">${showCatalog?'Fechar catálogo':'Buscar materiais'}</button> <button class="secondary" data-room-add="Materiais">Adicionar material avulso</button></div></div>`+
    (showCatalog?catalog(): '')+
    itemTable(newestFirst(room.items.filter(i=>i.kind==='Materiais')),[['Categoria','materialCategory'],...costColumns,lossColumn])+
    `<div class="room-cost-group"><div class="bar"><h3>Mão de obra</h3><button class="secondary" data-room-add="Mão de obra">Adicionar lançamento</button></div>${itemTable(newestFirst(room.items.filter(i=>i.kind==='Mão de obra')),costColumns)}</div>`
  ):'');
}
function adjustQuote(type){
 const dialog=$('#quote-adjustment');
 const form=dialog.querySelector('form');
 const commissions=type==='commissions';
 const tax=type==='tax';
 const fields=commissions?[
  ['sellerName','Nome do vendedor','text'],['seller','Comissão do vendedor (%)','number'],
  ['referralName','Nome do indicador','text'],['referral','Comissão do indicador (%)','number']
 ]:tax?[['tax','Alíquota efetiva de imposto (%)','number']]:[['discount','Desconto percentual do projeto (%)','number'],['finalPrice','Valor final da venda (R$)','number']];
 $('#quote-adjustment-title').textContent=commissions?'Comissões do orçamento':tax?'Imposto do orçamento':'Ajustar valor da venda';
 $('#quote-adjustment-fields').innerHTML=fields.map(([key,label,type])=>{
  const attributes=key==='finalPrice'?'min="0.01" max="100000000" step="0.01"':type==='number'?'min="0" max="99.99" step="0.01" required':'maxlength="120"';
  const value=project.payment[key]??(type==='number'&&key!=='finalPrice'?0:'');
  return `<label>${label}<input type="${type}" name="${key}" ${attributes} value="${h(value)}"></label>`;
 }).join('');
 $('#quote-adjustment-note').textContent=commissions?'Os dois percentuais incidem sobre o valor da venda após o desconto. Use 0% quando não houver comissão.':tax?'Informe a alíquota efetiva deste orçamento. O valor é aplicado sobre a venda após o desconto.':'Se preencher o valor final, o orçamento usa esse total exato, sem aplicar o desconto percentual sobre ele. Deixe o valor final em branco para voltar ao percentual.';
 $('#quote-adjustment-error').textContent='';
 form.onsubmit=event=>{
  event.preventDefault();
  const values=new FormData(form);
  const changes=Object.fromEntries(fields.map(([key,,type])=>[key,type==='number'?Number(values.get(key)):String(values.get(key)??'').trim()]));
  if(commissions&&changes.seller+changes.referral>=100){
   $('#quote-adjustment-error').textContent='A soma das comissões deve ser inferior a 100%.';
   return;
  }
  if(commissions||tax)ops.pricingOverrides(project)[tax?'tax':'referral']=true;
  if(!commissions&&!tax&&project.status==='Aprovado'&&!project.roomApprovals?.length&&!Number.isFinite(project.approvedSale)){
   const {finalPrice,...payment}=project.payment;
   const approved=ops.approvedTotal({...project,payment});
   if(Number.isFinite(approved))project.approvedSale=approved;
  }
  if(changes.finalPrice===0){
   delete changes.finalPrice;
   delete project.payment.finalPrice;
  }
  Object.assign(project.payment,changes);
  save();dialog.close();render();
 };
 dialog.showModal();
}
function catalog(){
 const groups=category==='stock'?`<label>Grupo de custo<select id="catalog-group"><option value="">Todos</option>
 ${editableMaterialCosts.map(key=>`<option value="${key}" ${catalogGroup===key?'selected':''}>${materialLabels[key]}</option>`).join('')}</select></label>`:'';
 return card('Consultar materiais',`<div class="fields"><div><label for="category">Fonte</label><select id="category"><option value="stock" ${category==='stock'?'selected':''}>Estoque da Oficina</option><option value="mdf" ${category==='mdf'?'selected':''}>Chapas de MDF · referência</option></select></div>${groups}<div><label for="search">Buscar por nome, categoria ou fornecedor</label><input id="search" type="search" value="${h(query)}"></div></div><p class="fine" style="margin-top:8px">${category==='stock'?(screen==='Despesas'?'Use o custo cadastrado no Estoque como referência da compra. O lançamento não movimenta o saldo.':'Use o custo cadastrado no Estoque. Adicionar ao orçamento não movimenta o saldo.'):'Preços de referência do Gasômetro Madeiras · planilha de 19/11/2026.'}</p><div id="catalogResults">${catalogResults()}</div>`);
}
function catalogResults(){
 const fromStock=category==='stock';
 if(!fromStock&&!data)return `<p>${loadFailed?'Não foi possível carregar o catálogo de MDF.':'Carregando o catálogo de MDF…'}</p>`;
 const entries=fromStock?ops.stockCatalog():data.mdf.map(([brand,name,thickness,cost,link],id)=>({
  id,name,cost:Number(cost),unit:'chapa',description:`${brand} · ${thickness} mm`,link
 }));
 const terms=norm(query).trim().split(/\s+/);
 const matches=entries.filter(item=>{
  const group=fromStock?stockMaterialCategory(item):'mdfFita';
  if(fromStock&&catalogGroup&&group!==catalogGroup)return false;
  const haystack=norm([item.name,item.category,materialLabels[group],item.supplier,item.description,item.unit].filter(Boolean).join(' '));
  return terms.every(term=>haystack.includes(term));
 });
 if(!matches.length)return '<p class="fine">Nenhum material encontrado.</p>';
 const end=Math.ceil(matches.length/20);
 page=Math.min(page,end-1);
 const rows=matches.slice(page*20,page*20+20).map(item=>{
  const name=item.link?`<a href="${h(item.link)}" target="_blank" rel="noopener noreferrer">${h(item.name)}</a>`:h(item.name);
  const description=[materialLabels[fromStock?stockMaterialCategory(item):'mdfFita'],item.supplier,item.description].filter(Boolean).join(' · ');
  const balance=fromStock?`<td>${h(item.quantity.toLocaleString('pt-BR'))} ${h(item.unit)}</td>`:'';
  return `<tr class="catalog-row"><td>${name}<small>${h(description)}</small></td><td>${money(item.cost)} / ${h(item.unit)}</td>${balance}<td>${project?`<button data-use="${h(item.id)}">Adicionar</button>`: ''}</td></tr>`;
 }).join('');
 return `<div class="scroll"><table><thead><tr><th>Produto</th><th>${fromStock?'Custo unitário':'Preço de referência'}</th>${fromStock?'<th>Saldo</th>':''}<th></th></tr></thead><tbody>${rows}</tbody></table></div><div class="bar" style="margin-top:12px"><span class="fine">${matches.length} resultados · página ${page+1} de ${end}</span><div><button class="secondary" data-page="-1" ${!page?'disabled':''}>Anterior</button> <button class="secondary" data-page="1" ${page+1>=end?'disabled':''}>Próxima</button></div></div>`;
}
const draftFormSelector='form[data-op-form],#room-form';
const formKey=form=>[form.dataset.opForm||form.id,form.dataset.id||'',form.dataset.record||''].join(':');
let renderedPage='';
function readDrafts(){
 const drafts=new Map();
 for(const form of view.querySelectorAll(draftFormSelector)){
  if(!editedForms.has(form))continue;
  drafts.set(formKey(form),Array.from(form.elements).filter(el=>el.name&&el.type!=='file').map(el=>[el.name,el.value,el.checked]));
 }
 return drafts;
}
function restoreDrafts(drafts){
 for(const form of view.querySelectorAll(draftFormSelector)){
  const fields=drafts.get(formKey(form));
  if(!fields)continue;
  for(const [name,value,checked] of fields){
   const el=form.elements.namedItem(name);
   if(!el)continue;
   if(el.type==='checkbox')el.checked=checked;
   else if(el.tagName!=='SELECT'||Array.from(el.options).some(option=>option.value===value))el.value=value;
  }
  editedForms.add(form);
 }
}
function render(){
 let job=productionCardId&&ops.productionJob(productionCardId);
 if(productionCardId&&!job){productionCardId='';productionExpense='';screen='Produção';ops.reset();}
 const linkedProject=job&&activeProjects().find(record=>record.id===job.quote);
 if(linkedProject){
  project=linkedProject;
  if(sections.includes(screen)&&screen!=='Orçamentos')ops.updateProductionScope(linkedProject);
 }
 else if(job&&screen!=='Produção'){screen='Produção';productionExpense='';editingRooms=false;ops.reset();}
 if(!job&&screen==='Despesas'&&!hasProjectApproval(project))project=selectableProjects()[0]??project;
 const page=[screen,inRooms(),ops.contextId(),project?.id||'',productionCardId,productionExpense].join(':');
 const drafts=renderedPage===page?readDrafts():new Map();
 renderedPage=page;
 $('#heading').textContent=job?'Produção / Ficha do projeto':titles[screen]||screen;
 $('#nav').innerHTML=mainMenu.map(n=>`<button data-go="${n}" aria-current="${n===(job?'Produção':screen==='Resumo'?'Orçamentos':screen==='Catálogos'?'Estoque':financeScreens.has(screen)?'Financeiro':screen)}">${n==='Despesas'?'Resumo financeiro do projeto':n}</button>`).join('');
 view.dataset.screen=screen;
 $('#backup').disabled=!project;
 if(!job&&screen==='Despesas'&&!hasProjectApproval(project)){
  view.innerHTML=card('Nenhum projeto aprovado','<p>O Resumo financeiro fica disponível após a aprovação total ou parcial do orçamento.</p><button class="secondary" data-go="Orçamentos">Abrir orçamentos</button>');
  return;
 }
 if(!project&&(screen==='Resumo'||quoteTools.includes(screen)||(financeScreens.has(screen)&&screen!=='Financeiro'))){
  view.innerHTML=(financeScreens.has(screen)?financeNavigation():'')+card('Nenhum orçamento ativo','<p>Crie um orçamento ou restaure um registro na aba Orçamentos.</p><button data-new>Novo orçamento</button> <button class="secondary" data-go="Orçamentos">Abrir carteira</button>');
  return;
 }
 if(job&&screen==='Produção')view.innerHTML=productionOverview(job,linkedProject);
 else if(job&&screen==='Despesas')view.innerHTML=productionExpense||hasProjectApproval(project)?items():card('Aguardando aprovação','<p>O Resumo financeiro fica disponível após a aprovação do orçamento.</p>');
 else if(job&&screen==='Mão de obra')view.innerHTML=items();
 else if(financeScreens.has(screen)){
  const content=screen==='Financeiro'?ops.render('Financeiro'):(job?'':card('Projeto',projectPicker()))+(screen==='Precificação'?pricing():payments());
  view.innerHTML=financeNavigation()+content;
 }else{
  view.innerHTML=screen==='Usuários'?sync.panel():inRooms()?roomEditor():sections.includes(screen)?ops.render(screen):screen==='Resumo'?summary():screen==='Catálogos'?card('Catálogos', '<button class="secondary" data-go="Estoque">Voltar ao estoque</button>'+(project?projectPicker():''))+catalog():card('Projeto',projectPicker())+items();
 }
 if(job)view.insertAdjacentHTML('afterbegin',productionHeader(job,linkedProject));
 restoreDrafts(drafts);
 const movementForm=view.querySelector('form[data-op-form="movement"]');
 if(movementForm)ops.updateMovementFields(movementForm);
}
document.addEventListener('click',event=>{
 const b=event.target.closest('button'); if(!b)return;
 if(b.hasAttribute('data-compose')){choosePayment(project);return;}
 if(b.dataset.sync){void sync.action(b.dataset.sync);return;}
 if(b.hasAttribute('data-production-close')){
  productionCardId='';productionExpense='';editingRooms=false;ops.reset();screen='Produção';render();return;
 }
 if(b.dataset.productionSection&&productionCardId){
  const section=b.dataset.productionSection;
  productionExpense=['material','hora-extra','gerais'].includes(section)?section:'';
  showExpenseCatalog=false;
  if(section==='materials'){openRooms(project);return;}
  editingRooms=false;screen=productionExpense?'Despesas':section;
  ops.showProductionSection(screen,project);render();return;
 }
 const {go,add,remove,use,page:delta}=b.dataset;
 if(go){
  const inFicha=productionCardId&&!b.closest('#nav')&&['Resumo','Precificação','Cartão e boleto','Financeiro','Briefings','Detalhamentos','Clientes','Estoque','Pós-venda'].includes(go);
  if(!inFicha){productionCardId='';productionExpense='';}
  editingRooms=false;screen=go;
  if(inFicha)ops.showProductionSection(screen,project);else ops.reset();
  render();return;
 }
 if(b.hasAttribute('data-use-pricing')&&project){
  const defaults=ops.defaults();
  Object.assign(project.payment,defaults);
  project.pricingOverrides={};save();render();return;
 }
 if(inRooms()&&b.hasAttribute('data-enable-multiplier')){
  const input=$('#f-multiplier');
  if(!input.reportValidity())return;
  const value=input.value===''?ops.defaults().multiplier:Number(input.value);
  project.mode='Multiplicador';project.payment.multiplier=value;
  ops.pricingOverrides(project).multiplier=input.value!=='';
  save();render();return;
 }
 if((inRooms()||screen==='Resumo')&&b.dataset.quoteAdjust){adjustQuote(b.dataset.quoteAdjust);return;}
 if(inRooms()&&b.hasAttribute('data-room-tab')){activeRoom=b.dataset.roomTab;showCatalog=false;render();return;}
 if(inRooms()&&b.hasAttribute('data-room-catalog')){showCatalog=!showCatalog;render();if(showCatalog)$('#search').focus();return;}
 if(screen==='Despesas'&&b.hasAttribute('data-expense-catalog')){
  showExpenseCatalog=!showExpenseCatalog;render();if(showExpenseCatalog)$('#search')?.focus();return;
 }
 if(screen==='Despesas'&&Object.hasOwn(expenseTypes,b.dataset.expenseAdd)){
  const key=b.dataset.expenseAdd,[label,unit]=expenseTypes[key];
  addItem({expenseType:key,expenseDate:todayInBrazil(),expenseTeam:key==='hora-extra'?project.team:undefined,name:key==='material'?'':label,unit});return;
 }
 if(inRooms()&&b.dataset.roomAdd){
  const kind=b.dataset.roomAdd,room=activeRoomData();
  if(room)addItem({kind,room:room.key?room.name:'',unit:kind==='Mão de obra'?'hora':kind==='Despesas'?'serviço':'unidade'});
  return;
 }
 if(b.dataset.op){ops.click(event);return;}
 if(add!==undefined){addItem();return;}
 if(remove){project.items=project.items.filter(i=>i.id!==remove);save();render();return;}
 if(delta){page+=Number(delta);$('#catalogResults').innerHTML=catalogResults();return;}
 if(use!==undefined&&project){
  const stock=category==='stock'?ops.stockItem(use):undefined;
  const row=category==='mdf'?data?.mdf[Number(use)]:undefined;
  const seed=stock?ops.stockSeed(stock):row?{name:row[1],unit:'chapa',cost:Number(row[3]),materialCategory:'mdfFita'}:null;
  if(!seed)return;
  if(screen==='Despesas'){
   addItem({...seed,kind:'Despesas',expenseType:'material',expenseDate:todayInBrazil(),room:''});$('#search')?.focus();
  }else if(inRooms()){
   const room=activeRoomData();
   if(room){addItem({...seed,room:room.key?room.name:''});$('#search')?.focus();}
  }else{openRooms(project,seed);}
  return;
 }
 if(b.hasAttribute('data-new'))newProject();
 if(b.id==='save-page'){
  const isPending=f=>editedForms.has(f)&&f.dataset.opForm!=='new-quote';
  const pending=[...view.querySelectorAll(draftFormSelector)].filter(isPending).map(formKey);
  for(const formId of pending){
   const form=[...view.querySelectorAll(draftFormSelector)].find(f=>formKey(f)===formId);
   if(!form||!isPending(form))continue;
   if(!form.reportValidity())return;
   if(form.dataset.opForm==='plan'){
    if(!ops.saveCutOptions(form))return;
    editedForms.delete(form);render();
   }else{
    form.requestSubmit();
    if(editedForms.has(form))return;
   }
  }
  const savedProjects=save(), savedOperations=ops.persist();
  if(!savedProjects||!savedOperations)$('#saved').textContent='Não foi possível salvar todas as alterações neste navegador.';
  return;
 }
 if(b.id==='backup'&&project){
  const q=result();
  const blob=new Blob([JSON.stringify({...project,calculo:q},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download='orcamento-oficina.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
});
document.addEventListener('input',event=>{
 const input=event.target;
 if(input.form)editedForms.add(input.form);
 if(input.id==='search'){query=input.value;page=0;$('#catalogResults').innerHTML=catalogResults();return;}
 if(input.name==='cep'&&input.form?.dataset.opForm==='Clientes'){void ops.lookupCep(input);return;}
 if(input.id==='op-search'){ops.updateFilter(input);return;}
 const materialKey=input.dataset.actualMaterial;
 if(project&&editableMaterialCosts.includes(materialKey)){
  if(!input.validity.valid)return;
  setManualMaterialCost(project.actualFinances??={},materialKey,input.value===''?undefined:Number(input.value));
  $('#financial-outcome').innerHTML=financialOutcome();
  save();return;
 }
 if(input.id==='actual-days'&&project){
  if(!input.validity.valid)return;
  const actual=project.actualFinances??={};
  if(input.value==='')delete actual.days;
  else actual.days=Number(input.value);
  const outcome=$('#financial-outcome');if(outcome)outcome.innerHTML=financialOutcome();
  save();return;
 }
 if(input.id==='quote-description'&&project){
  project.description=input.value;
  save();return;
 }
 if(input.id==='room-notes'&&inRooms()&&activeRoom){
  project.roomNotes={...project.roomNotes,[activeRoom]:input.value};
  save();return;
 }
 if(input.id==='room-price'){
  const prices=project.roomPrices??={};
  if(input.value==='')delete prices[activeRoom];
  else project.roomPrices={...prices,[activeRoom]:cents(Math.max(0,Math.min(Number(input.value),100000000)))};
  refreshCalc();save();return;
 }
 const {key:k,col}=input.dataset;
 if(['area','meter','fixedPrice'].includes(k)){project[k]=Math.min(Number(input.max),Math.max(0,Number(input.value)));save();const next=document.createElement('div');next.innerHTML=summary();for(const id of ['quoteMetrics','summaryAlert','summaryTotals','roomTotals'])$('#'+id).innerHTML=next.querySelector('#'+id).innerHTML;return;}
 if(k==='multiplier'){
  if(input.value===''||!input.validity.valid)return;
  project.mode='Multiplicador';
  const selector=$('#quote-mode');
  if(selector)selector.value=project.mode;
  project.payment.multiplier=Number(input.value);
  ops.pricingOverrides(project).multiplier=true;
  refreshCalc();save();return;
 }
 if(k&&input.tagName==='INPUT'){
  if(input.type==='text'){project[k]=input.value;if(k==='client'){delete project.clientId;$('#quote-client').value='';}}
  else {
   const n=input.value==='' ? (k==='tax'?'':0) : Math.min(100,Math.max(0,Number(input.value)));
   if(['tax','referral'].includes(k))ops.pricingOverrides(project)[k]=true;
   if(['cardShare','cardRate','finance'].includes(k))delete project.payment.method;
   project.payment[k]=n;
   refreshCalc();
  }
  save();
 }
 if(col&&col!=='expenseType'&&col!=='materialCategory'){
  const tr=input.closest('tr');const item=project.items.find(i=>i.id===tr.dataset.row);
  item[col]=input.type==='number'?(col==='cost'&&input.value===''?'':Math.min(col==='loss'?100:Infinity,Math.max(0,Number(input.value)))):input.value;
  const categorySelect=tr.querySelector('[data-col="materialCategory"]');
  if(categorySelect)categorySelect.value=materialCategory(item,item.stockId&&ops.stockItem(item.stockId));
  tr.querySelector('[data-line-total]').textContent=money(itemTotal(item));
  if(inRooms())refreshCalc();else $('#subtotal').textContent=money(screen==='Despesas'?expenseSubtotal():result().totals[screen]);
  if(screen==='Despesas'&&$('#financial-outcome'))$('#financial-outcome').innerHTML=financialOutcome();
  save();
 }
});
function refreshCalc(){
 const q=result();
 if(inRooms()){$('#room-numbers').innerHTML=roomNumbers();$('#multiplier-status').textContent=multiplierStatus();}
 if(screen==='Precificação'){$('#priceMessage').textContent=q.error;$('#priceDetails').innerHTML=priceDetails(q);}
 if(screen==='Cartão e boleto'){$('#payMessage').textContent=q.error;$('#payDetails').innerHTML=payDetails(q);}
}
document.addEventListener('change',event=>{
 const input=event.target;
 if(input.id==='op-marker'){ops.updateFilter(input);return;}
 if(input.id==='delivery-days'){
  const days=Number(input.value);
  if(input.value===''&&project.status!=='Aprovado'&&!project.roomApprovals?.length)delete project.deliveryDays;
  else if(validDeliveryDays(days))project.deliveryDays=days;
  else{input.value=project.deliveryDays??'';$('#saved').textContent='Informe de 1 a 3.650 dias úteis.';return;}
  save();render();return;
 }
 if(input.id==='delivery-approval'){
  if(project.status!=='Aprovado'||!input.value||!input.validity.valid){input.value=project.approvedOn??'';return;}
  project.approvedOn=input.value;
  save();render();return;
 }
 if(input.id==='quote-client'){
  const client=ops.clientById(input.value);
  project.clientId=client?.id||'';
  if(client)project.client=client.name;
  save();render();return;
 }
 if(input.id==='quote-mode'){
  project.mode=input.value;
  if(project.mode==='Multiplicador'&&!(project.payment.multiplier>0))project.payment.multiplier=ops.defaults().multiplier;
  save();render();return;
 }
 if(input.form)editedForms.add(input.form);
 if(input.form?.dataset.opForm==='movement'&&['direction','usage'].includes(input.name)){ops.updateMovementFields(input.form);return;}
 if(input.id==='dashboard-year'||input.id==='team-report-month'||input.id==='agenda-team'||input.name==='detailBrief'||input.dataset.clientStage||input.dataset.productionStage||input.dataset.qstatus||input.id==='op-restore'){ops.change(event);return;}
 if(input.id==='projects'){
  const selected=selectableProjects().find(p=>p.id===input.value);
  if(!selected)return;
  editingRooms=false;project=selected;
  showExpenseCatalog=false;render();return;
 }
 if(input.dataset.col==='materialCategory'&&Object.hasOwn(materialLabels,input.value)){
  const item=project.items.find(record=>record.id===input.closest('tr').dataset.row);
  if(item?.kind==='Materiais'){item.materialCategory=input.value;input.value=materialCategory(item,item.stockId&&ops.stockItem(item.stockId));refreshCalc();save();}
  return;
 }
 if(input.dataset.col==='expenseType'&&Object.hasOwn(expenseTypes,input.value)){
  const item=project.items.find(record=>record.id===input.closest('tr').dataset.row);
  if(item?.kind==='Despesas'){item.expenseType=input.value;if(input.value==='hora-extra')item.expenseTeam=project.team;else delete item.expenseTeam;save();if(productionExpense)render();}
  return;
 }
 if(input.id==='catalog-group'){catalogGroup=input.value;page=0;$('#catalogResults').innerHTML=catalogResults();return;}
 if(input.id==='category'){category=input.value;page=0;render();}
 if(input.tagName==='SELECT'&&input.dataset.key){if(['installments','grace'].includes(input.dataset.key))delete project.payment.method;project.payment[input.dataset.key]=Number(input.value);refreshCalc();save();}
 if(['area','meter','fixedPrice'].includes(input.dataset.key)){input.value=project[input.dataset.key]||'';return;}
 if(input.dataset.key==='multiplier'){input.value=project.payment.multiplier??'';return;}
 if(input.type==='number'&&input.dataset.key&&input.value!=='') input.value=project.payment[input.dataset.key];
 if(input.type==='number'&&input.dataset.col&&input.value!=='') input.value=project.items.find(i=>i.id===input.closest('tr').dataset.row)[input.dataset.col];
});
document.addEventListener('submit',event=>{
 if(event.target.id!=='room-form'){ops.submit(event);return;}
 event.preventDefault();
 const name=new FormData(event.target).get('room').trim().replace(/\s+/g,' ');
 if(!name){const input=event.target.elements.namedItem('room');input.value='';input.reportValidity();return;}
 editedForms.delete(event.target);
 if(!(project.rooms??=[]).some(room=>normalizeName(room)===normalizeName(name)))project.rooms.push(name);
 if(inRooms()){activeRoom=normalizeName(name);showCatalog=false;}
 save();render();
});
const sync=sharedWorkspace({
 h,confirmAction,
 render(){
  const focus=document.activeElement;
  const search=focus?.matches('#op-search,#search')?{id:focus.id,start:focus.selectionStart,end:focus.selectionEnd}:null;
  render();
  if(search){
   const input=document.getElementById(search.id);
   input?.focus({preventScroll:true});
   input?.setSelectionRange(search.start,search.end);
  }
 },
 snapshot:()=>({projects,operations:ops.snapshot()}),
 apply(next){
  const selected=project?.id;
  projects=next.projects;
  project=activeProjects().find(record=>record.id===selected)??activeProjects()[0];
  if(project?.id!==selected){editingRooms=false;activeRoom='';showCatalog=false;}
  ops.hydrate(next.operations);
  try{localStorage.setItem(key,JSON.stringify(projects));}catch{/* hosted copy is available */}
 },
 canRefresh:()=>!document.querySelector('dialog[open],#proposal-preview:not([hidden]),[data-brief-files][open]:not([data-file-category=details]),[data-brief-upload] button:disabled')
  &&!document.activeElement?.matches('input:not(#op-search):not(#search),textarea,select')&&readDrafts().size===0
});
render();
sync.start();
function openSharedProposal(){
 const sharedProposal=readSharedProposal();
 if(sharedProposal)void showProposalPreview(sharedProposal);
}
window.addEventListener('hashchange',openSharedProposal);
openSharedProposal();
try {
 const response=await fetch('./catalogo.json?v=materiais-estoque');
 if(!response.ok) throw Error('Catálogo indisponível');
 data=await response.json();
} catch { loadFailed=true; }
render();

