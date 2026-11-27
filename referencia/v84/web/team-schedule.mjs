import {deliveryDate} from './delivery.mjs?v=aprovar-ambientes';
import {quoteRooms} from './model.mjs?v=despesas-projeto';

export const teams=['W&D','AF&F','L&AS','V&M','R'];
export const defaultTeamDays=5;
export const validTeamDays=days=>Number.isInteger(days)&&days>=1&&days<=90;

export function approvedTeamRooms(project){
 if(project.roomApprovals?.length)return project.roomApprovals;
 if(project.status!=='Aprovado')return [];
 const rooms=quoteRooms(project);
 return (rooms.length?rooms:[{key:'',name:'Projeto'}]).map(room=>({...room,approvedOn:project.approvedOn}));
}

const dayBefore=date=>new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
const onOrAfter=date=>deliveryDate(dayBefore(date),1);
export function validTeamEnd(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const parsed=new Date(value+'T00:00:00Z');
 return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}
const roomDuration=project=>validTeamDays(project.teamDays)?project.teamDays:defaultTeamDays;

function workEnd(start,rooms,days){
 let end=dayBefore(start);
 for(let i=0;i<rooms;i++)end=deliveryDate(end,days);
 return end;
}

export function isTeamService(record){
 return ['Manutenção','Pós-venda'].includes(record.serviceType);
}

export function isTeamWorkday(date){
 return validTeamEnd(date)&&onOrAfter(date)===date;
}

function availableSlot(start,rooms,days,requestedEnd,services){
 let end=requestedEnd&&requestedEnd>=start?requestedEnd:workEnd(start,rooms,days);
 let conflict=Boolean(requestedEnd&&requestedEnd<start);
 for(const service of services){
  if(service.date<start)continue;
  if(service.date>end)break;
  start=deliveryDate(service.date,1);
  end=workEnd(start,rooms,days);
  conflict=Boolean(requestedEnd&&end!==requestedEnd);
 }
 return {start,end,conflict};
}

export function planTeamWork(projects,jobs,today,services=[]){
 const jobsByQuote=new Map(jobs.filter(job=>job.quote).map(job=>[job.quote,job]));
 const schedules=new Map(teams.map(team=>[team,{entries:[],services:[],free:onOrAfter(today)}]));
 for(const service of services){
  if(isTeamService(service)&&service.serviceStatus!=='Realizado'&&validTeamEnd(service.date)&&service.date>=today){
   schedules.get(service.serviceTeam)?.services.push(service);
  }
 }
 for(const schedule of schedules.values())schedule.services.sort((a,b)=>a.date.localeCompare(b.date));
 const unassigned=[];
 const queue=[];
 for(const project of projects){
  const job=jobsByQuote.get(project.id);
  if(job?.stage==='Concluído')continue;
  const rooms=approvedTeamRooms(project).filter(room=>!job?.completedTeamRooms?.includes(room.key));
  if(!rooms.length)continue;
  if(!schedules.has(project.team)){unassigned.push(project);continue;}
  const approvedOn=rooms.map(room=>room.approvedOn).filter(Boolean).sort()[0]||today;
  queue.push({project,rooms,approvedOn});
 }
 queue.sort((a,b)=>a.approvedOn.localeCompare(b.approvedOn)||
  (a.project.createdAt||'').localeCompare(b.project.createdAt||''));
 for(const {project,rooms} of queue){
  const schedule=schedules.get(project.team);
  const earliest=onOrAfter([today,schedule.free,project.teamNotBefore||''].sort().at(-1));
  const requestedEnd=validTeamEnd(project.teamEndOn)?project.teamEndOn:'';
  const {start,end,conflict}=availableSlot(earliest,rooms.length,roomDuration(project),requestedEnd,schedule.services);
  schedule.entries.push({project,rooms,start,end,conflict});
  schedule.free=deliveryDate(end,1);
 }
 for(const schedule of schedules.values()){
  for(const service of schedule.services){
   if(service.date===schedule.free)schedule.free=deliveryDate(schedule.free,1);
  }
 }
 return {schedules,unassigned};
}

export function quoteTeamEstimate(project,schedule,today){
 const booked=schedule.entries.find(entry=>entry.project.id===project.id);
 if(booked)return booked;
 if(approvedTeamRooms(project).length||project.status==='Recusado')return null;
 const count=quoteRooms(project).length;
 if(!count)return null;
 const start=onOrAfter([schedule.free,today,project.teamNotBefore||''].sort().at(-1));
 return availableSlot(start,count,roomDuration(project),validTeamEnd(project.teamEndOn)?project.teamEndOn:'',schedule.services??[]);
}

