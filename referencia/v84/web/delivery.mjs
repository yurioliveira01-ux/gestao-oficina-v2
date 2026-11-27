const fixedHolidays=new Set(['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25']);
const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'});

export const todayInBrazil=()=>localDate.format(new Date());
export const validDeliveryDays=days=>Number.isInteger(days)&&days>=1&&days<=3650;
export const formatDay=date=>date?date.split('-').reverse().join('/'):'';

function goodFriday(year){
 // Gregorian computus (Meeus/Jones/Butcher).
 const cycle=year%19;
 const century=Math.floor(year/100), remainder=year%100;
 const leapCenturies=Math.floor(century/4);
 const lunarCorrection=Math.floor((century-Math.floor((century+8)/25)+1)/3);
 const epact=(19*cycle+century-leapCenturies-lunarCorrection+15)%30;
 const weekday=(32+2*(century%4)+2*Math.floor(remainder/4)-epact-remainder%4)%7;
 const correction=Math.floor((cycle+11*epact+22*weekday)/451);
 const offset=epact+weekday-7*correction+114;
 return new Date(Date.UTC(year,Math.floor(offset/31)-1,offset%31-1)).toISOString().slice(0,10);
}

export function deliveryDate(approval,days){
 if(!validDeliveryDays(days)||!/^\d{4}-\d{2}-\d{2}$/.test(approval??''))return '';
 const date=new Date(approval+'T00:00:00Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==approval)return '';
 const movable=new Map();
 while(days>0){
  date.setUTCDate(date.getUTCDate()+1);
  const weekday=date.getUTCDay();
  if(weekday===0||weekday===6)continue;
  const iso=date.toISOString().slice(0,10), year=date.getUTCFullYear();
  if(!movable.has(year))movable.set(year,goodFriday(year));
  if(!fixedHolidays.has(iso.slice(5))&&iso!==movable.get(year))days--;
 }
 return date.toISOString().slice(0,10);
}

export function projectDelivery(project){
 if(project?.status!=='Aprovado')return '';
 const dates=project.roomApprovals?.map(room=>deliveryDate(room.approvedOn,project.deliveryDays)).filter(Boolean);
 return dates?.length?dates.sort().at(-1):deliveryDate(project.approvedOn,project.deliveryDays);
}
export const deliveryTerms=project=>validDeliveryDays(project.deliveryDays)?
 `${project.deliveryDays} ${project.deliveryDays===1?'dia útil':'dias úteis'} após a aprovação`:project.delivery;

