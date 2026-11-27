export function reportMonths(today){
 const month=new Date(today.slice(0,7)+'-01T00:00:00Z');
 const label=new Intl.DateTimeFormat('pt-BR',{month:'short',year:'2-digit',timeZone:'UTC'});
 return Array.from({length:6},(_,index)=>{
  const date=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+index-3,1));
  return {key:date.toISOString().slice(0,7),label:label.format(date)};
 });
}

export function monthlyFlow(months,actual,planned){
 const totals=(entries)=>{
  const result=new Map();
  for(const {date,value} of entries){
   if(!date||!Number.isFinite(value))continue;
   const month=date.slice(0,7);
   result.set(month,(result.get(month)??0)+value);
  }
  return result;
 };
 const done=totals(actual), open=totals(planned);
 return months.map(({key,label})=>({label,values:[done.get(key)??0,open.get(key)??0]}));
}

export function teamPerformance(teams,deliveries){
 return teams.map(team=>{
  const entries=deliveries.filter(delivery=>delivery.team===team&&delivery.date);
  const comparable=entries.filter(entry=>entry.due);
  const onTime=comparable.filter(entry=>entry.date<=entry.due).length;
  return {label:team,values:[entries.length],onTime,comparable:comparable.length};
 });
}

export function cashFlowForYear(year,ledger){
 const format=new Intl.DateTimeFormat('pt-BR',{month:'short',timeZone:'UTC'});
 const months=Array.from({length:12},(_,index)=>({
  key:year+'-'+String(index+1).padStart(2,'0'),
  label:format.format(new Date(Date.UTC(2000,index,1)))
 }));
 const entries=type=>ledger
  .filter(item=>item.status==='Liquidado'&&item.type===type)
  .map(item=>({date:item.settledOn,value:item.amount}));
 return monthlyFlow(months,entries('Receita'),entries('Despesa'));
}

export function deliveredProjectTotals(teams,deliveries){
 return teams.map(team=>{
  const entries=deliveries.filter(entry=>entry.team===team);
  const valued=entries.filter(entry=>Number.isFinite(entry.value));
  return {
   label:team,
   count:entries.length,
   value:entries.length&&!valued.length?undefined:valued.reduce((sum,entry)=>sum+entry.value,0),
   missingValue:entries.length-valued.length
  };
 });
}

