export const paymentMethods={
  entrada:'Entrada / Pix',vista:'À vista / Pix',entrega:'Na entrega / Pix',
  cartao:'Cartão de crédito',debito:'Cartão de débito',santander:'Boleto Santander',cheque:'Cheque'
};
export const maxInstallments={cartao:21,santander:24,cheque:4};
export const hasFee=method=>['cartao','debito','santander'].includes(method);
export const extraPaymentMethods={dividido:'À vista · 50% de entrada e 50% na entrega',cheque:'Cheque em até 4×',misto:'Combinar formas de pagamento'};
export function paymentPreset(method, installments=1){
  const line=(method,unit,value)=>({method,unit,value,rate:0,installments:1,grace:30});
  if(method==='dividido')return [line('entrada','percent',50),line('entrega','balance',0)];
  if(method==='cheque')return [{...line('cheque','balance',0),installments}];
  return [line('entrada','percent',20),line('cartao','balance',0)];
}
export function paymentMix(lines){
  if(!Array.isArray(lines)||!lines.length||lines.length>12)return {error:'Adicione de 1 a 12 partes ao pagamento.'};
  let percent=0, fixed=0, variableFee=0, fixedFee=0, balance;
  for(const line of lines){
    const {method,unit,value,installments,grace,rate}=line;
    if(!Object.hasOwn(paymentMethods,method)||!['percent','amount','balance'].includes(unit))return {error:'Revise as formas de pagamento.'};
    if(!Number.isInteger(installments)||installments<1||installments>(maxInstallments[method]??1)
      ||method==='santander'&&![30,60,90].includes(grace))return {error:'Revise as parcelas e a carência do pagamento.'};
    if(hasFee(method)&&(!Number.isFinite(rate)||rate<0||rate>=100))return {error:'Informe a taxa de cada operação de cartão ou boleto.'};
    const fee=hasFee(method)?rate/100:0;
    if(unit==='balance'){
      if(balance)return {error:'Escolha apenas uma forma para o saldo restante.'};
      balance={fee};
    }else{
      if(!Number.isFinite(value)||value<=0)return {error:'Informe um valor maior que zero em cada parte do pagamento.'};
      if(unit==='percent'){percent+=Math.round(value*100);variableFee+=value/100*fee;}
      else{fixed+=Math.round(value*100);fixedFee+=value*fee;}
    }
  }
  if(percent>10000||percent===10000&&fixed>0)return {error:'As partes ultrapassam 100% do valor da proposta.'};
  if(balance){
    variableFee+=(1-percent/10000)*balance.fee;
    fixedFee-=fixed/100*balance.fee;
  }
  function allocate(sale){
    const total=Math.round(sale*100);
    let cumulative=0;
    const parts=lines.map(line=>{
      let amount=0;
      if(line.unit==='amount')amount=Math.round(line.value*100);
      if(line.unit==='percent'){
        const previous=Math.round(total*cumulative/10000);
        cumulative+=Math.round(line.value*100);
        amount=Math.round(total*cumulative/10000)-previous;
      }
      return {...line,amount};
    });
    const remainder=total-parts.reduce((sum,line)=>sum+line.amount,0);
    if(remainder<0)return {error:'Os valores informados ultrapassam o total da proposta após desconto.'};
    if(balance)parts.find(line=>line.unit==='balance').amount=remainder;
    else if(remainder>0)return {error:'Falta distribuir parte da proposta. Use Saldo restante para completar o valor.'};
    return {parts:parts.map(line=>({...line,fee:hasFee(line.method)?Math.round(line.amount*line.rate/100)/100:0,amount:line.amount/100}))};
  }
  return {variableFee,fixedFee,allocate,exactTotal:lines.every(line=>line.unit==='amount')?fixed/100:null,minTotal:percent<10000?fixed/100/(1-percent/10000):0};
}

