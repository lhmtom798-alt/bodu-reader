import {ingest,migrate} from './importer.js'
const controller=new AbortController()
self.onmessage=async({data})=>{
  if(data.cancel){controller.abort();return}
  const report=(value,label)=>postMessage({value,label})
  try{
    if(data.legacy){postMessage({hash:await migrate(data.legacy)});return}
    const result=await ingest(data.file,data.enc,data.cover,report,controller.signal)
    postMessage({result})
  }catch(e){postMessage({error:e.message,name:e.name})}
}
