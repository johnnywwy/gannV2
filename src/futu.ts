export function ftCode(s: string){
 const i=s.lastIndexOf('.')
 return i<0?s:s.slice(i+1)+'.'+s.slice(0,i)
}
export function ftType(p: string){
 const types:Record<string,string>={day:'K_DAY',week:'K_WEEK',month:'K_MON',quarter:'K_QUARTER',year:'K_YEAR'}
 return types[p]||'K_'+(parseInt(p)*(p.endsWith('h')?60:1))+'M'
}
export function ftAdjust(i: number|string){return ['None','qfq','hfq'][Number(i)]||'qfq'}
