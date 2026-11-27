import {PDFDocument, StandardFonts, rgb} from './vendor/pdf-lib.mjs';

const currency = new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'});
const colors = {ink:rgb(.09,.22,.19),muted:rgb(.29,.37,.33),accent:rgb(.67,.53,.34),line:rgb(.87,.90,.87),paper:rgb(.94,.96,.94),white:rgb(1,1,1)};
const width=595.28, height=841.89, margin=46, content=width-2*margin;

function printable(value,font){
 return Array.from(String(value??'').normalize('NFC').replace(/\s+/g,' ').trim(), character=>{
  try {font.encodeText(character);return character;}
  catch {return '?';}
 }).join('');
}

function wrap(value,font,size,maxWidth){
 const lines=[];
 let line='';
 for(const word of printable(value,font).split(' ')){
  const combined=line?line+' '+word:word;
  if(font.widthOfTextAtSize(combined,size)<=maxWidth){line=combined;continue;}
  if(line)lines.push(line);
  line='';
  for(const character of word){
   if(line&&font.widthOfTextAtSize(line+character,size)>maxWidth){lines.push(line);line='';}
   line+=character;
  }
 }
 if(line)lines.push(line);
 return lines;
}

export async function createProposalPdf({company,project,details,description,rooms,total}){
 const pdf=await PDFDocument.create();
 pdf.setTitle('Proposta comercial');
 pdf.setCreator('Oficina | Orçamentos');
 const regular=await pdf.embedFont(StandardFonts.Helvetica);
 const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 let page,y;
 const write=(value,x,y,size,font=regular,color=colors.ink)=>page.drawText(value,{x,y,size,font,color});
 const rule=y=>page.drawLine({start:{x:margin,y},end:{x:width-margin,y},color:colors.line,thickness:.8});
 function newPage(){
  page=pdf.addPage([width,height]);
  y=height-margin;
  page.drawRectangle({x:margin,y:y-80,width:content,height:80,color:colors.ink});
  const brand=wrap(company,bold,10,content-36)[0]||'Oficina Móveis Planejados';
  write(brand,margin+18,y-24,10,bold,colors.white);
  write('Proposta comercial',margin+18,y-55,24,bold,colors.white);
  page.drawRectangle({x:margin,y:y-80,width:content,height:3,color:colors.accent});
  y-=112;
 }
 const keep=space=>{if(y-space<margin+20)newPage();};
 newPage();
 for(const line of wrap(project,bold,18,content)){keep(26);write(line,margin,y,18,bold);y-=23;}
 y-=9;
 for(const [label,value] of details){
  const lines=wrap(value,regular,11,content-134);
  if(!lines.length)continue;
  lines.forEach((line,index)=>{
   keep(18);
   if(!index)write(label,margin,y,10,bold,colors.muted);
   write(line,margin+134,y,11);
   y-=17;
  });
 }
 if(description){
  y-=10;
  keep(44);
  write('Descrição do orçamento',margin,y,11,bold);
  y-=19;
  for(const paragraph of description.split(/\r?\n/)){
   const lines=wrap(paragraph,regular,11,content);
   if(!lines.length){y-=8;continue;}
   for(const line of lines){keep(18);write(line,margin,y,11);y-=15;}
  }
 }
 y-=22;
 const tableHeader=()=>{
  write('Ambiente',margin+10,y,11,bold);
  const label='Valor final';
  write(label,width-margin-10-bold.widthOfTextAtSize(label,11),y,11,bold);
  y-=10;rule(y);y-=17;
 };
 keep(53);tableHeader();
 for(const room of rooms){
  const lines=wrap(room.name,regular,11,content-160);
  const rowHeight=Math.max(26,lines.length*14+10);
  if(y-rowHeight<margin+20){newPage();tableHeader();}
  lines.forEach((line,index)=>write(line,margin+10,y-index*14,11));
  const amount=currency.format(room.sale);
  write(amount,width-margin-10-bold.widthOfTextAtSize(amount,11),y,11,bold);
  y-=rowHeight-12;rule(y);y-=12;
 }
 y-=12;
 keep(54);
 page.drawRectangle({x:margin,y:y-40,width:content,height:46,color:colors.paper});
 write('Total da proposta',margin+12,y-21,13,bold);
 const finalValue=currency.format(total);
 write(finalValue,width-margin-12-bold.widthOfTextAtSize(finalValue,18),y-22,18,bold);
 for(const [index,p] of pdf.getPages().entries()){
  p.drawText(`${index+1} / ${pdf.getPageCount()}`,{x:width-margin-27,y:28,size:9,font:regular,color:colors.muted});
 }
 return pdf.save();
}

