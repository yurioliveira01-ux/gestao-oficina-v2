const headings=['Nome','Categoria','Valor Unitário (R$)','Unidade','Quantidade em Estoque','Estoque Mínimo','Fornecedor','Descrição'];
function parseRows(text){
 const rows=[];
 let row=[],field='',quoted=false;
 for(let i=0;i<text.length;i++){
  const char=text[i];
  if(quoted){
   if(char==='"'&&text[i+1]==='"'){field+='"';i++;}
   else if(char==='"')quoted=false;
   else field+=char;
  }else if(char==='"'&&!field)quoted=true;
  else if(char===';'){row.push(field);field='';}
  else if(char==='\r'||char==='\n'){
   if(char==='\r'&&text[i+1]==='\n')i++;
   row.push(field);
   if(row.some(cell=>cell.trim()))rows.push(row);
   row=[];field='';
  }else field+=char;
 }
 if(quoted)throw Error('O CSV contém um campo entre aspas incompleto.');
 row.push(field);
 if(row.some(cell=>cell.trim()))rows.push(row);
 return rows;
}
export function readStockCsv(text){
 const [header,...rows]=parseRows(text.replace(/^\uFEFF/,''));
 const indexes=headings.map(name=>header?.findIndex(cell=>cell.trim()===name)??-1);
 if(indexes.includes(-1)||!rows.length)throw Error('Selecione o CSV exportado em Materiais no MarcenPro.');
 return rows.map((row,index)=>{
  const [name,category,price,unit,quantity,minimum,supplier,description]=indexes.map(i=>row[i]?.trim()??'');
  const numbers=[price,quantity,minimum].map(string=>/^\d+(?:[.,]\d+)?$/.test(string)?Number(string.replace(',','.')):NaN);
  if(row.length!==header.length||!name||!category||!unit||numbers.some(n=>!Number.isFinite(n)))throw Error('Revise os dados do registro '+(index+1)+' no CSV.');
  const [cost,qty,min]=numbers;
  return {name,category,unit,cost,qty,min,supplier,description};
 });
}
const identity=item=>JSON.stringify([item.name,item.category,item.unit].map(value=>String(value??'').normalize('NFC').trim().toLocaleLowerCase('pt-BR')));
export function mergeStock(rows,stock,id,date){
 const known=new Map();
 for(const item of stock){
  const key=identity(item);
  known.set(key,(known.get(key)??0)+1);
 }
 const materials=[],movements=[];
 for(const row of rows){
  const key=identity(row),count=known.get(key)??0;
  if(count){known.set(key,count-1);continue;}
  const {qty,...fields}=row;
  const item={id:id(),...fields};
  materials.push(item);
  if(qty>0)movements.push({id:id(),stock:item.id,delta:qty,quote:'',reason:'Saldo inicial · MarcenPro',date});
 }
 return {materials,movements,skipped:rows.length-materials.length};
}

