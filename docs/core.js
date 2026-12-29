// Offsets use UTF-16 code units, the same unit as DOM Range and String.indexOf.
export function decode(buffer, enc='auto'){
  const bytes=new Uint8Array(buffer)
  const read=name=>new TextDecoder(name,{fatal:true}).decode(bytes)
  let text, codec=enc
  if(enc==='auto'){
    if(bytes[0]===255&&bytes[1]===254) codec='utf-16le'
    else if(bytes[0]===254&&bytes[1]===255) codec='utf-16be'
    else{
      try{text=read('utf-8');codec='utf-8'}catch{codec='gb18030'}
    }
  }
  try{text??=read(codec)}catch{throw Error('无法解码，请在导入时手动选择编码，或另存为 UTF-8。')}
  if(/[\x00-\x08\x0e-\x1f]/.test(text.slice(0,16384))) throw Error('文件含二进制数据，请选择纯文本或检查编码。')
  return {text,codec}
}
// Read independent headings. A long run of chapters/sections is stronger
// evidence than a few prose lines that happen to start with "scene N".
const numbered=/^[【「《\[]?\s*第\s*([零〇○一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟廿0-9０-９]+)\s*([章節节卷回篇部集幕话話折])/
const volumeRe=/^(?:第\s*[零〇一二三四五六七八九十百千万0-9０-９]+\s*卷|卷[零〇一二三四五六七八九十百千万0-9０-９]+)/
const extra=/^番外(?:篇|卷)?(?=$|[\s第：:·—（(【、0-9一二三四五六七八九十])/u
const auxiliary=/^(?:序章|楔子|引子|前言|序言|后记|後記|尾声|终章|序)(?:$|[\s：:·—0-9一二三四五六七八九十])/
export function numeral(s){
  s=s.normalize('NFKC').replace(/[〇○]/g,'零').replace(/两/g,'二')
  if(/^\d+$/.test(s))return Number(s)
  if(/^[零一二三四五六七八九]+$/.test(s))return Number([...s].map(x=>'零一二三四五六七八九'.indexOf(x)).join(''))
  let sum=0,v=0,tenK=0
  for(const x of s){
    const digit='零一二三四五六七八九'.indexOf(x)
    if(digit>=0)v=digit
    else if(x==='万'){tenK=(sum+v)*10000;v=sum=0}
    else if('十百千'.includes(x)){sum+=(v||1)*10**' 十百千'.indexOf(x);v=0}
    else return null
  }
  return tenK+sum+v
}
export function annotate(toc){
  let volume='',num=0
  for(const c of toc){
    if(c.volume!=null)volume=c.volume
    else if(volumeRe.test(c.title))volume=c.title
    if(extra.test(c.title))volume='番外'
    c.volume=volume
    const m=c.title.match(numbered)
    c.number=m&&m[2]!=='卷'?numeral(m[1]):null
    if(c.number!==null)c.ordinal=++num
  }
  return num
}
export function split(text,fallback='正文',progress=()=>{}){
  const result=[]
  let regular=0
  if(text.length>15000){
    for(const line of text.matchAll(/(?:^|[\r\n])[ \t　]*第\s*[零一二三四五六七八九十百千0-9０-９]+\s*[章节節回]/g)){
      if(++regular>=2)break
    }
  }
  const many=regular>=2
  let name=fallback,body=[],titled=false,volume='',last=0,volHeader=false
  function flush(){
    if(body.length||titled)result.push({title:name,volume,text:body.join('\n')})
    if(result.length>40000)throw Error('章节超过 4 万，请分册导入。')
    body=[];titled=false
  }
  // Avoid retaining an extra array containing all 200k+ source lines.
  for(const match of text.matchAll(/[^\r\n\u2028\u2029]+/g)){
    if(match.index-last>262144){last=match.index;progress(last/text.length)}
    const line=match[0].trim()
    if(!line)continue
    if(line.length<=80){
      const section=line.match(numbered)
      if(volumeRe.test(line)){
        flush();volume=line;volHeader=true;name=line;continue
      }
      const bonus=extra.test(line)
      if(bonus||section&&!(many&&section[2]==='幕')||auxiliary.test(line)||/^chapter\s+[0-9ivxlcdm]+\b/i.test(line)){
        flush();volHeader=false
        if(bonus)volume='番外'
        name=line;titled=true;continue
      }
      if(volHeader&&line.length<=24&&volumeRe.exec(volume)?.[0]===volume){
        volume+='　'+line;name=volume;volHeader=false;continue
      }
    }
    volHeader=false
    body.push(line)
  }
  flush()
  return result
}
export function cleanName(file){
  const stem=file.replace(/\.(?:txt|epub)$/i,'').trim()
  const author=stem.match(/(?:作者|著者)\s*[：:]\s*([^（(【\[\s]+)/)?.[1]||''
  const title=stem.match(/《([^》]+)》/)?.[1]||stem.replace(/^(?:【[^】]{1,15}】|\[[^\]]{1,15}\])\s*/,'').replace(/(?:\s*[(（]\d+[)）])+$/,'').replace(/[_\s-]*(?:UTF[-_]?8(?:兼容版)?|GB(?:18030|K)|精校(?:错别字)?(?:\d+(?:\.\d+)*)?版?|校对版|作者[：:].*)$/i,'').trim()
  return {title:(title||stem||'无题').slice(0,200),author:author.slice(0,100)}
}
export function prepare(chapters){
  const toc=[],parts=[]
  let length=0
  for(const c of chapters){
    if(!c.title&&!c.text)continue
    if(toc.length>=40000||length+c.text.length>25000000)throw Error('超过 4 万章或 2500 万字，请分册导入。')
    const start=length, first=parts.length
    const title=(c.title||'正文').slice(0,180)
    // Hard cap on layout work, including books with no headings or line breaks.
    let pos=0
    do{
      let end=Math.min(c.text.length,pos+12000)
      if(end<c.text.length){
        let br=c.text.lastIndexOf('\n',end-1)
        if(br<pos+6000)br=c.text.lastIndexOf('。',end-1)
        if(br>pos+6000)end=br+1
        if(/[\ud800-\udbff]/.test(c.text[end-1]))end--
      }
      const text=c.text.slice(pos,end)
      parts.push({text,start:length,chapter:toc.length,continued:pos>0&&c.text[pos-1]!=='\n'})
      length+=Math.max(text.length,1)
      pos=end
    }while(pos<c.text.length)
    toc.push({title,start,first,end:length,volume:c.volume})
  }
  if(!toc.length)throw Error('没有找到可阅读的正文。')
  return {toc,parts,length,numbered:annotate(toc),starts:parts.map(p=>p.start)}
}
export function locate(a,pos){
  let l=0,r=a.length
  while(l+1<r){let m=(l+r)>>1;if(a[m]<=pos)l=m;else r=m}
  return l
}
// A tiny per-section Bloom filter. Always verify possible matches against text.
export function fingerprint(s,bits=new Uint8Array(1024)){
  let prev=0
  for(let i=0;i<s.length;i++){
    let n=s.charCodeAt(i)
    const h=Math.imul(prev*65536+n,0x9e3779b1)>>>19
    if(i)bits[h>>3]|=1<<(h&7)
    prev=n
  }
  return bits
}
export function possible(bits,query){
  for(let i=1;i<query.length;i++){
    const h=Math.imul(query.charCodeAt(i-1)*65536+query.charCodeAt(i),0x9e3779b1)>>>19
    if(!(bits[h>>3]&(1<<(h&7))))return false
  }
  return true
}
