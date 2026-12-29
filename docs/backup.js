import {records} from './storage.js'
import {digest} from './importer.js'
import {locate} from './core.js'
const requireValid=condition=>{if(!condition)throw Error('备份格式或范围不正确，未修改本机数据。')}
const int=(n,max,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const flags={font:[0,1,2],theme:[0,1,2,3,4],day:[0,1,2,3],list:[true,false],sort:[0,1,2],pad:[14,23,36],leading:[1.55,1.85,2.15],indent:[0,2]}
export function validate(raw){
  requireValid(raw?.app==='bodu'&&raw.version===2&&Array.isArray(raw.books)&&raw.books.length<=10000)
  const prefs=raw.preferences
  requireValid(prefs&&int(prefs.size,34,15)&&int(prefs.brightness,100,40))
  const preferences={size:prefs.size,brightness:prefs.brightness}
  for(const [name,choices] of Object.entries(flags)){
    requireValid(choices.includes(prefs[name]))
    preferences[name]=prefs[name]
  }
  // 2.1 backups predate motion preferences.
  requireValid(prefs.turn===undefined||['paper','slide','none'].includes(prefs.turn))
  preferences.turn=prefs.turn??'paper'
  const seen=new Set()
  const books=raw.books.map(row=>{
    requireValid(row&&typeof row.key==='string'&&/^[a-f0-9]{64}$/.test(row.key)&&!seen.has(row.key))
    seen.add(row.key)
    const {key,length,position,marks}=row
    requireValid(int(length,25100000,1)&&Array.isArray(marks)&&marks.length<=100000&&marks.every(at=>int(at,length-1)))
    requireValid(position===null||position&&int(position.at,length-1)&&int(position.time,Date.now()+86400000)&&typeof position.done==='boolean')
    return {key,length,position:position&&{at:position.at,time:position.time,done:position.done},marks:[...new Set(marks)]}
  })
  return {books,preferences}
}
// Bind to both the edition and the interpretation of chapter boundaries.
// No text, file name, chapter title or excerpt is included in the JSON.
export async function keyOf(b){
  if(!b.digest)throw Error('未能验证书籍版本。')
  return digest([b.digest,b.length,...b.toc.map(c=>c.start)].join('/'))
}
export async function snapshot(library,pref){
  const books=[]
  const used=new Map()
  for(const b of library){
    const key=await keyOf(b)
    const position=JSON.parse(records.getItem('pos'+b.id))
    const marks=(JSON.parse(records.getItem('marks'+b.id))||[]).map(m=>m.at)
    const row=used.get(key)
    if(row){
      // V1 allowed duplicates. Only combine the exported records, leave both local copies intact.
      row.marks=[...new Set([...row.marks,...marks])]
      if(position&&(!row.position||position.time>row.position.time))row.position=position
    }else{
      const entry={key,length:b.length,marks,position}
      used.set(key,entry);books.push(entry)
    }
  }
  return {app:'bodu',version:2,created:new Date().toISOString(),...validate({app:'bodu',version:2,books,preferences:pref})}
}
export async function matchBackup(raw,library){
  const parsed=validate(raw),byKey=new Map()
  for(const b of library){
    const key=await keyOf(b)
    byKey.set(key,byKey.has(key)?null:b)
  }
  const matched=[]
  for(const row of parsed.books){
    const b=byKey.get(row.key)
    if(!b||b.length!==row.length)continue
    matched.push({b,row})
  }
  return {matched,skipped:parsed.books.length-matched.length,preferences:parsed.preferences}
}
export function applyRestore(plan,replace,settings){
  const changes=new Map()
  for(const {b,row} of plan.matched){
    const pk='pos'+b.id,mk='marks'+b.id
    if(row.position&&(replace||records.getItem(pk)===null))changes.set(pk,row.position)
    const list=JSON.parse(records.getItem(mk))||[]
    const existing=new Set(list.map(m=>m.at))
    const starts=b.toc.map(c=>c.start)
    for(const at of row.marks)if(!existing.has(at))list.push({at,c:locate(starts,at),text:''})
    if(list.length)changes.set(mk,list)
  }
  if(settings)changes.set('pref',plan.preferences)
  const previous=new Map()
  try{
    for(const [key,value] of changes){
      previous.set(key,records.getItem(key))
      records.setItem(key,JSON.stringify(value))
    }
  }catch(e){
    for(const [key,old] of [...previous].reverse())old===null?records.removeItem(key):records.setItem(key,old)
    throw e
  }
}
