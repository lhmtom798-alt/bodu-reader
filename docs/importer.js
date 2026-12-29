import {decode,split,prepare,cleanName} from './core.js'
import {get,commit,patchBook} from './db.js'
import {epub} from './epub.js'

export async function digest(data){
  if(!crypto.subtle)throw Error('内容核对需要可信 HTTPS 或本机地址。')
  const bytes=typeof data==='string'?new TextEncoder().encode(data):data
  const result=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,'0')).join('')
}
async function parseFile(file,enc,report){
  let bytes=await file.arrayBuffer()
  report(14,'识别编码与版本')
  if(/\.epub$/i.test(file.name))return {bytes,hash:await digest(bytes),format:'EPUB'}
  const {text,codec}=decode(bytes,enc)
  bytes=null
  if(text.length>32000000)throw Error('文字过多，请分册导入。')
  const hash=await digest(text.replace(/\r\n?/g,'\n'))
  return {text,codec,hash,format:'TXT'}
}
export async function migrate(b){
  if(b.digest)return b.digest
  const file=await get('files',b.id)
  const hash=file?(await parseFile(file,b.codec||'auto',()=>{})).hash:await digest('bodu-original-1/'+b.id)
  await patchBook(b.id,{digest:hash})
  b.digest=hash
  return hash
}
export async function ingest(file,enc,cover,report,signal){
  const check=()=>{if(signal.aborted)throw new DOMException('已取消','AbortError')}
  report(3,'在本机读取文件')
  const data=await parseFile(file,enc,report)
  check()
  report(29,'核对书架')
  const existing=await get('index','content:'+data.hash)
  if(existing&&await get('books',existing))return {id:existing,duplicate:true}
  const meta=cleanName(file.name)
  let chapters
  report(32,'整理目录')
  if(data.format==='TXT'){
    chapters=split(data.text,'正文',n=>report(32+Math.floor(27*n),'整理目录'))
    data.text=null
  }else{
    const info=await epub(data.bytes,check)
    data.bytes=null
    if(info.title)meta.title=info.title.slice(0,200)
    if(info.author)meta.author=info.author.slice(0,100)
    chapters=info.chapters
  }
  check();report(60,'按章分段')
  const {parts,...layout}=prepare(chapters)
  chapters=null
  const id=crypto.getRandomValues(new Uint32Array(4)).join('-')
  const book={...layout,...meta,id,added:Date.now(),cover:cover%3,art:cover,format:data.format,codec:data.codec,filename:file.name,digest:data.hash,revision:2}
  report(65,'保存至本机')
  const duplicate=await commit(book,parts,file,n=>report(65+Math.floor(n*34),'保存至本机'),signal)
  return {id:duplicate||id,duplicate:!!duplicate}
}
