import {cents,itemTotal} from './model.mjs?v=despesas-projeto';
import {completeCost} from './project-finances.mjs?v=total-manual';

export const validMonth=month=>typeof month==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month);
export const inMonth=(date,month)=>typeof date==='string'&&date.startsWith(month+'-');

export function teamMonthlyCosts(teams,projects,regular,month){
 const entries=projects.flatMap(project=>project.items
  .filter(item=>item.kind==='Despesas'&&item.expenseType==='hora-extra')
  .map(item=>({item,team:item.expenseTeam||project.team,date:item.expenseDate||item.createdAt?.slice(0,10)})))
  .filter(entry=>inMonth(entry.date,month));
 return teams.map(team=>{
  const records=entries.filter(entry=>entry.team===team).map(entry=>entry.item);
  const extras=records.every(completeCost)?cents(records.reduce((sum,item)=>sum+itemTotal(item),0)):undefined;
  const base=regular[team];
  return {team,base,extras,total:Number.isFinite(base)&&Number.isFinite(extras)?cents(base+extras):undefined};
 });
}

