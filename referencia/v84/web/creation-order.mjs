// Legacy operational records were appended. Legacy quotes were prepended.
export function newestFirst(records,{legacyNewestFirst=false,date='createdAt'}={}){
 const ordered=legacyNewestFirst?[...records]:[...records].reverse();
 const timestamp=record=>Date.parse(record[date])||0;
 return ordered.sort((a,b)=>timestamp(b)-timestamp(a));
}

