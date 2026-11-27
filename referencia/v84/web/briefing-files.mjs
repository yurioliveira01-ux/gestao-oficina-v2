const documents='.pdf,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.avif,.promob,.prom';
const accept=documents+',.skp,.zip';
const limit=50*1024*1024;
export function briefingFiles(briefId,h,category='attachments'){
 const detail=category==='details';
 return `<details data-brief-files="${h(briefId)}" data-file-category="${category}" ${detail?'open':''}><summary>${detail?'Arquivos de detalhamento':'Arquivos do cliente'}</summary>
  <p class="fine">${detail?'PDFs, imagens e arquivos Promob (.promob e .prom).':'PDFs, fotos, projetos SketchUp (SKP), arquivos Promob e ZIP.'} Até 50 MB por arquivo.</p>
  <form data-brief-upload><label>Selecionar arquivos<input name="files" type="file" accept="${detail?documents:accept}" multiple required></label><button>Enviar anexos</button></form>
  <p data-file-status role="status"></p><ul data-file-list></ul></details>`;
}
const endpoint=panel=>'/api/briefings/'+encodeURIComponent(panel.dataset.briefFiles)+'/'+panel.dataset.fileCategory;
async function request(url,options){
 const response=await fetch(url,options);
 if(response.ok)return response.json();
 const body=await response.json().catch(()=>null);
 throw Error(body?.error||'Não foi possível acessar os anexos.');
}
async function load(panel){
 const {files}=await request(endpoint(panel));
 const list=panel.querySelector('[data-file-list]');
 list.replaceChildren();
 if(!files.length){const item=document.createElement('li');item.textContent='Nenhum arquivo anexado.';list.append(item);}
 for(const file of files){
  const item=document.createElement('li'),link=document.createElement('a');
  link.href=endpoint(panel)+'/'+encodeURIComponent(file.id);
  link.textContent=file.name;
  item.append(link,' · '+(file.size/1024).toLocaleString('pt-BR',{maximumFractionDigits:1})+' KB');
  list.append(item);
 }
}
document.addEventListener('toggle',event=>{
 const panel=event.target;
 if(!panel.dataset.briefFiles||!panel.open)return;
 const status=panel.querySelector('[data-file-status]');
 status.textContent='Carregando anexos…';
 load(panel).then(()=>{status.textContent='';}).catch(err=>{status.textContent=err.message;});
},true);
document.addEventListener('submit',async event=>{
 const form=event.target;
 if(!form.matches('form[data-brief-upload]'))return;
 event.preventDefault();
 const input=form.elements.files;
 const files=Array.from(input.files);
 const panel=form.closest('[data-brief-files]');
 const status=panel.querySelector('[data-file-status]');
 const button=form.querySelector('button');
 if(button.disabled||!files.length)return;
 button.disabled=true;
 const errors=[];
 let count=0;
 try{
  for(const file of files){
   status.textContent='Enviando '+file.name+'…';
   try{
    if(file.size>limit)throw Error('O limite é de 50 MB por arquivo.');
    await request(endpoint(panel),{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Attachment-Name':encodeURIComponent(file.name)},body:file});
    count++;
   }catch(err){errors.push(file.name+': '+err.message);}
  }
  await load(panel).catch(err=>errors.push(err.message));
  input.value='';
  status.textContent=[count?count+' arquivo(s) enviado(s).':'',...errors].filter(Boolean).join(' ');
 }finally{button.disabled=false;}
});

