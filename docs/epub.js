import {inflateSync} from './vendor/fflate.js'
import {split} from './core.js'
const fail=msg=>{throw Error(msg||'EPUB 结构损坏，无法读取。')}
const utf8=new TextDecoder('utf-8',{fatal:true})
const crcTable=Uint32Array.from({length:256},(_,v)=>{
  for(let i=0;i<8;i++)v=v&1?0xedb88320^(v>>>1):v>>>1
  return v
})
function crc(bytes){
  let n=-1
  for(const b of bytes)n=(n>>>8)^crcTable[(n^b)&255]
  return (n^-1)>>>0
}
// Read only requested documents. No paths are written to disk.
export function archive(buffer){
  const d=new DataView(buffer),u=i=>d.getUint16(i,true),l=i=>d.getUint32(i,true)
  let z=d.byteLength-22
  while(z>=Math.max(0,d.byteLength-65557)&&l(z)!==0x06054b50)z--
  if(z<0||l(z)!==0x06054b50||u(z+4)||u(z+6))fail()
  const files=new Map()
  let k=l(z+16),budget=96000000
  for(let i=0;i<u(z+10);i++){
    if(l(k)!==0x02014b50)fail()
    const path=utf8.decode(new Uint8Array(buffer,k+46,u(k+28)))
    if(files.has(path))fail()
    files.set(path,k)
    k+=46+u(k+28)+u(k+30)+u(k+32)
  }
  return path=>{
    const k=files.get(path)
    if(k==null)fail('EPUB 缺少必要文件。')
    if(u(k+8)&1)fail('不支持加密或受 DRM 保护的 EPUB。')
    const offset=l(k+42),size=l(k+24)
    if(size>24000000||(budget-=size)<0)fail('EPUB 解压后过大，请分册导入。')
    if(l(offset)!==0x04034b50)fail()
    const raw=new Uint8Array(buffer,offset+30+u(offset+26)+u(offset+28),l(k+20))
    const bytes=u(k+10)===0?raw:u(k+10)===8?inflateSync(raw,{out:new Uint8Array(size+1)}):fail()
    if(bytes.length!==size||crc(bytes)!==l(k+16))fail()
    return utf8.decode(bytes)
  }
}
const all=(root,tag)=>Array.from(root.getElementsByTagNameNS('*',tag))
function xml(s){
  if(/<!ENTITY/i.test(s))fail('不支持带自定义实体的电子书。')
  const doc=new DOMParser().parseFromString(s.replace(/&nbsp;/g,'&#160;').replace(/&emsp;/g,'&#8195;'),'application/xml')
  if(all(doc,'parsererror').length)fail('EPUB 文档格式有误，请使用标准 UTF-8 XHTML 文件。')
  return doc
}
function resolve(base,href){
  const name=decodeURIComponent(href.split(/[?#]/)[0])
  if(!name)return base
  if(/^(?:\/|[a-z]+:)/i.test(name))fail()
  const parts=base.split('/').slice(0,-1)
  for(const bit of name.split('/')){
    if(bit==='..'){if(!parts.length)fail();parts.pop()}
    else if(bit&&bit!=='.')parts.push(bit)
  }
  return parts.join('/')
}
function extract(doc,fallback){
  const root=all(doc,'body')[0]
  if(!root)return []
  let blocks=[],line='',title=''
  function flush(){if(line.trim())blocks.push(line.trim());line=''}
  function walk(el){
    if(el.nodeType===3||el.nodeType===4){line+=el.nodeValue.replace(/\s+/g,' ');return}
    if(el.nodeType!==1)return
    const tag=el.localName.toLowerCase()
    if(/^(script|style|object|iframe|svg|nav|rt|rp|noscript|template|audio|video)$/.test(tag)||el.hasAttribute('hidden'))return
    const block=/^(h[1-6]|br|p|div|li|blockquote|tr|section|article|pre|hr)$/.test(tag)
    if(block)flush()
    if(/^h[1-6]$/.test(tag)&&!blocks.length&&!title){title=el.textContent.trim();return}
    for(const child of el.childNodes)walk(child)
    if(block)flush()
  }
  walk(root);flush()
  if(!blocks.length)return []
  const label=title||fallback||all(doc,'title')[0]?.textContent.trim()||'正文'
  const sections=split(blocks.join('\n'),label)
  if(title&&sections[0]?.title===title&&sections.length>1&&sections[0].text==='')sections.shift()
  return sections
}
export async function epub(buffer,check=()=>{}){
  let read,opf,base
  try{
    read=archive(buffer)
    base=all(xml(read('META-INF/container.xml')),'rootfile')[0].getAttribute('full-path')
    opf=xml(read(base))
  }catch{fail('无法打开 EPUB，请检查文件是否完整、未加密且符合规范。')}
  const title=all(opf,'title')[0]?.textContent.trim(),author=all(opf,'creator')[0]?.textContent.trim()
  const items=new Map(),labels=new Map()
  for(const node of all(opf,'item')){
    const attr=s=>node.getAttribute(s)||''
    const href=attr('href')
    if(/^(?:[a-z]+:|\/)/i.test(href))continue
    const path=resolve(base,href)
    items.set(attr('id'),{path,type:attr('media-type')})
    const nav=attr('properties').split(/\s+/).includes('nav')
    if(nav||attr('media-type').includes('ncx')){
      try{
        const doc=xml(read(path))
        for(const link of all(doc,nav?'a':'content')){
          const key=resolve(path,link.getAttribute(nav?'href':'src'))
          const text=nav?link.textContent:all(link.parentNode,'text')[0]?.textContent
          if(text&&!labels.has(key))labels.set(key,text.trim())
        }
      }catch{} // Navigation is optional, spine order is authoritative.
    }
  }
  const chapters=[]
  let i=0
  for(const ref of all(opf,'itemref')){
    check()
    const item=items.get(ref.getAttribute('idref'))
    if(!item)fail('阅读顺序引用了缺失或外部的章节。')
    if(!/html|xml/.test(item.type)||ref.getAttribute('linear')==='no')continue
    try{
      for(const c of extract(xml(read(item.path)),labels.get(item.path)))chapters.push(c)
    }catch{fail('第 '+(i+1)+' 个文档无法读取，请检查 EPUB 是否损坏、加密或格式不兼容。')}
    if(++i%40===0)await new Promise(r=>setTimeout(r,0))
  }
  if(!chapters.length)fail('未找到可读文本，暂不支持图片书或加密书。')
  return {title,author,chapters}
}
