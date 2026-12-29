import {namespace} from './storage.js'
const ready=new Promise((resolve,reject)=>{
  const req=indexedDB.open(namespace+'books',1)
  req.onupgradeneeded=()=>{
    for(const name of ['books','files','parts','index'])req.result.createObjectStore(name)
  }
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
})
export async function get(table,key){
  const db=await ready
  return new Promise((resolve,reject)=>{
    const store=db.transaction(table).objectStore(table)
    const req=key===undefined?store.getAll():store.get(key)
    req.onsuccess=()=>{
      const value=req.result
      if(table==='files'&&value?.boduBytes===1){
        try{resolve(new File([value.bytes],value.name,{type:value.type,lastModified:value.lastModified}))}
        catch(error){reject(error)}
      }else resolve(value)
    }
    req.onerror=()=>reject(req.error)
  })
}
export async function change(names,action){
  const db=await ready
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(names,'readwrite')
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error||Error('写入失败，请检查本机剩余空间。'))
    try{action(n=>tx.objectStore(n))}catch(e){tx.abort();reject(e)}
  })
}
export function putBook(book,parts,file){
  return change(['books','parts','files'],store=>{
    store('books').add(book,book.id)
    if(file)store('files').add(file,book.id)
    const s=store('parts')
    parts.forEach((p,i)=>s.add(p,[book.id,i]))
  })
}
export function erase(id){
  return change(['books','parts','files','index'],store=>{
    const read=store('books').get(id)
    read.onsuccess=()=>{
      const digest=read.result?.digest
      if(!digest)return
      const index=store('index'),key='content:'+digest,check=index.get(key)
      check.onsuccess=()=>{
        if(check.result!==id)return
        const others=store('books').getAll()
        others.onsuccess=()=>{
          const alt=others.result.find(b=>b.id!==id&&b.digest===digest)
          if(alt)index.put(alt.id,key)
          else index.delete(key)
        }
      }
    }
    for(const name of ['books','files','index'])store(name).delete(id)
    store('parts').delete(IDBKeyRange.bound([id,0],[id,Infinity]))
  })
}

// V2 deliberately keeps the four v1 stores and keys readable in both directions.
// The digest key and the complete book commit together, even across tabs.
export async function commit(book,parts,file,progress,signal){
  try{return await commitOnce(book,parts,file,progress,signal)}
  catch(error){
    // Some WebKit stores reject File/Blob writes. Retry the aborted transaction
    // once with the original bytes. Do not retry a cancellation or quota error.
    if(signal?.aborted||!['UnknownError','DataCloneError','NotSupportedError'].includes(error.name))throw error
    const raw={boduBytes:1,name:file.name,type:file.type,lastModified:file.lastModified,bytes:await file.arrayBuffer()}
    return commitOnce(book,parts,raw,progress,signal)
  }
}
async function commitOnce(book,parts,file,progress,signal){
  const db=await ready
  if(signal?.aborted)throw new DOMException('已取消','AbortError')
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['books','parts','files','index'],'readwrite')
    const books=tx.objectStore('books'),segments=tx.objectStore('parts'),index=tx.objectStore('index')
    let duplicate
    const abort=()=>{try{tx.abort()}catch{}}
    signal?.addEventListener('abort',abort,{once:true})
    const cleanup=()=>signal?.removeEventListener('abort',abort)
    tx.oncomplete=()=>{cleanup();resolve(duplicate)}
    tx.onabort=()=>{cleanup();reject(tx.error||new DOMException('已取消','AbortError'))}
    const request=index.get('content:'+book.digest)
    request.onsuccess=()=>{
      if(!request.result)return write()
      const test=books.getKey(request.result)
      test.onsuccess=()=>{if(test.result)duplicate=test.result;else write()}
    }
    function write(){
      try{
        books.add(book,book.id);tx.objectStore('files').add(file,book.id)
        index.put(book.id,'content:'+book.digest)
        let i=0
        function batch(){
          let last
          const end=Math.min(parts.length,i+80)
          while(i<end){last=segments.add(parts[i],[book.id,i]);i++}
          progress(i/parts.length)
          if(i<parts.length)last.onsuccess=batch
        }
        batch()
      }catch(e){abort();reject(e)}
    }
  })
}
export async function patchBook(id,patch){
  return change(['books','index'],store=>{
    const req=store('books').get(id)
    req.onsuccess=()=>{
      if(!req.result)return
      const updated={...req.result,...patch}
      store('books').put(updated,id)
      if(patch.digest)store('index').put(id,'content:'+patch.digest)
    }
  })
}
export async function batchParts(id,start,end){
  const db=await ready
  return new Promise((resolve,reject)=>{
    const req=db.transaction('parts').objectStore('parts').getAll(IDBKeyRange.bound([id,start],[id,end]))
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
