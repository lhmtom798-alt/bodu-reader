import {get,change,batchParts} from './db.js'
import {fingerprint,possible} from './core.js'
const fold=s=>s.replace(/[A-Z]/g,x=>x.toLowerCase())
self.onmessage=async({data:{id,query,limit}})=>{
  try{
    const book=await get('books',id),count=book.starts.length
    let index=await get('index',id)
    const fresh=index?.length!==count*1024
    if(fresh)index=new Uint8Array(count*1024)
    const results=[]
    let more=false
    // One IndexedDB read per block, skipping blocks without candidates.
    for(let base=0;base<count;base+=48){
      const end=Math.min(count,base+48)
      const wanted=[]
      for(let i=base;i<end;i++){
        if(fresh||possible(index.subarray(i*1024,i*1024+1024),query))wanted.push(i)
      }
      if(!wanted.length)continue
      const first=wanted[0],last=wanted.at(-1)
      const parts=await batchParts(id,first,Math.min(last+1,count-1))
      for(const i of wanted){
        const part=parts[i-first],c=book.toc[part.chapter]
        const head=c.first===i?fold(c.title):''
        let s=part.text
        if(part.start+part.text.length<c.end&&i+1<count)s+=parts[i-first+1].text.slice(0,79)
        const lower=fold(s)
        if(fresh){
          const bits=index.subarray(i*1024,i*1024+1024)
          fingerprint(lower,bits);fingerprint(head,bits)
        }
        if(more)continue
        function add(offset,snippet,title=false){
          if(results.length<limit)results.push({chapter:part.chapter,offset,snippet,title})
          else more=true
        }
        if(head.includes(query))add(part.start,'章节标题',true)
        for(let j=lower.indexOf(query);j>=0&&j<part.text.length&&!more;j=lower.indexOf(query,j+query.length))
          add(part.start+j,s.slice(Math.max(0,j-15),j+query.length+24))
      }
      if(more&&!fresh)break
      postMessage({progress:Math.floor(100*end/count),fresh})
    }
    if(fresh)try{await change(['books','index'],store=>{
      const r=store('books').getKey(id)
      r.onsuccess=()=>{if(r.result)store('index').put(index,id)}
    })}catch{} // Indexed search can fall back to scanning on a full disk.
    postMessage({results,more})
  }catch{postMessage({error:'搜索未完成，请重试。'})}
}
