import {records} from './storage.js'
import {get,putBook,erase,patchBook} from './db.js'
import {annotate,prepare,locate} from './core.js'
import {ingest,migrate,digest} from './importer.js'
import {snapshot,matchBackup,applyRestore} from './backup.js'
import {createTurn} from './turn.js'
import {samples} from './samples.js'
const $=s=>document.querySelector(s)
const home=$('#home'),reader=$('#reader'),paper=$('#paper'),page=$('#page'),panel=$('#panel'),dialog=$('dialog')
const lines={
 find:'M16 16l5 5 M18 10a8 8 0 1 0-16 0a8 8 0 1 0 16 0',
 about:'M4 8h6m4 0h6M4 16h10m4 0h2M10 8a2 2 0 1 0 4 0a2 2 0 1 0-4 0M14 16a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
 import:'M12 4v16M4 12h16',arrow:'M4 12h16m-7-7 7 7-7 7',
 book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
 more:'M5 12h.4M12 12h.4M19 12h.4',
 list:'M8 5h13M8 12h13M8 19h13M3 5h.2M3 12h.2M3 19h.2',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 back:'M15 4l-8 8 8 8',mark:'M6 3h12v18l-6-4-6 4z',
 jump:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
 night:'M21 14a9 9 0 0 1-11-11A9.1 9.1 0 1 0 21 14Z',
 day:'M17 12a5 5 0 1 0-10 0 5 5 0 1 0 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1m0-14-1 1M6 18l-1 1',
 type:'M10 2h4l.6 2.5 2 .9 2.3-1.3 2.1 3.6-1.8 1.9.2 2.3 2.1 1.6-1.1 4-2.8-.1-1.7 1.5.1 2.2-4 .9-1.3-2.2-2.2-.6-2.1 1.2-2.6-3.2 1.3-2.4-.6-2.1L2 11.5l.7-4 2.7-.2L7 5.5 6.8 3.6z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
 close:'M6 6l12 12M18 6 6 18',sort:'M8 4v16m-4-4 4 4 4-4M16 20V4m-4 4 4-4 4 4'
}
lines.search=lines.find;lines.toc=lines.list
const icon=(id,fill='none')=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="'+fill+'" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="'+(id==='more'?3:1.75)+'"><path d="'+lines[id]+'"/></svg>'
for(const b of document.querySelectorAll('[data-act]'))if(lines[b.dataset.act])b.insertAdjacentHTML('afterbegin',icon(b.dataset.act))
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const btn=(act,label,v='',cls='')=>'<button class="'+cls+'" data-act="'+act+'" data-v="'+esc(v)+'">'+label+'</button>'
const entry=(act,v,title,sub='',active=false)=>btn(act,'<strong>'+esc(title)+'</strong>'+(sub?'<small>'+esc(sub)+'</small>':''),v,'entry'+(active?' active':''))
let timer,worker,book,part,partNo,offset=0,pageNo=0,total=1,anchors=[],nodes=[],ticket=0,library=[],update
const storage=(key,def)=>JSON.parse(records.getItem(key)??'null')??def
const save=(key,val)=>{try{records.setItem(key,JSON.stringify(val));return true}catch{notice('无法保存，请检查本机空间')}}
const pref={turn:'paper',size:21,indent:2,brightness:100,pad:23,leading:1.85,font:0,theme:1,day:1,list:false,sort:0,...storage('pref',{})}
const themes=[['白雪','#fff','#282725'],['暖纸','#f6efdf','#312d28'],['青竹','#dce9d8','#27342d'],['雾蓝','#dfe8ed','#233238'],['夜间','#191b1d','#bdbab4']]
const covers=['dawn','pine','dusk','bridge','cloud','reeds']
const state=b=>storage('pos'+b.id,{at:0,time:0})
const marks=()=>storage('marks'+book.id,[])
const percent=(b,at)=>at>=b.length?'100%':(Math.floor(10000*at/b.length)/100).toFixed(2)+'%'
function titleAt(b,at){
  const c=b.toc[locate(b.chapterStarts,at)]
  return c.volume&&c.volume!==c.title?c.volume.split(/[：　]/)[0]+' · '+c.title:c.title
}
function recent(time){
  const minutes=Math.max(0,Math.floor((Date.now()-time)/60000))
  if(minutes<1)return '刚刚读到'
  if(minutes<60)return minutes+' 分钟前'
  if(minutes<1440)return Math.floor(minutes/60)+' 小时前'
  return new Date(time).toLocaleDateString('zh-CN',{month:'short',day:'numeric'})
}
const loadingError=e=>e.name==='QuotaExceededError'?'本机存储空间不足，导入已取消。':e.message||'操作失败，请重试。'
function notice(text,ms=2300){
  const t=$('#toast');t.textContent=text;t.hidden=false;clearTimeout(timer);timer=setTimeout(()=>t.hidden=true,ms)
}
function close(){
  if(job){job.abort();return}
  worker?.terminate();worker=null;dialog.close()
  panel.replaceChildren()
}
function sheet(title,html){
  releaseMotion()
  worker?.terminate();worker=null
  $('#sheetHead h2').textContent=title;panel.innerHTML=html
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
}
dialog.oncancel=e=>{e.preventDefault();close()}
dialog.onclick=e=>{
  const r=dialog.getBoundingClientRect()
  if(e.target===dialog&&(e.clientY<r.top||e.clientY>r.bottom||e.clientX<r.left||e.clientX>r.right))close()
}
function appearance(){
  const [,bg,ink]=themes[pref.theme]
  document.documentElement.dataset.theme=pref.theme===4?'night':'day'
  const style=reader.style
  style.setProperty('--shade',1-pref.brightness/100);style.setProperty('--indent',pref.indent+'em')
  for(const [k,v] of Object.entries({paper:bg,text:ink,size:pref.size+'px',pad:pref.pad+'px',leading:pref.leading,font:['-apple-system,"PingFang SC",sans-serif','var(--serif)','"Kaiti SC",STKaiti,var(--serif)'][pref.font]}))style.setProperty('--'+k,v)
  // Match the document canvas and browser chrome to the composited page,
  // including the reader's brightness overlay. Never tint the library.
  const rgb=(bg==='#fff'?'ffffff':bg.slice(1)).match(/../g)
  const surface=book?'#'+rgb.map(c=>Math.round(parseInt(c,16)*pref.brightness/100).toString(16).padStart(2,'0')).join(''):pref.theme===4?'#151716':'#faf9f5'
  document.documentElement.style.setProperty('--surface',surface)
  $('meta[name="theme-color"]').content=surface
  $('meta[name="color-scheme"]').content=pref.theme===4?'dark':'light'
  $('[data-act=night]').innerHTML=pref.theme===4?icon('day')+'日间':icon('night')+'夜间'
}
function shelf(){
  const list=library.map(b=>({...b,...state(b)})).sort((a,b)=>b.time-a.time||b.added-a.added)
  const b=list[0]
  let hero=b?'<section class="hero"><div class="kicker">'+icon('book')+(b.time?recent(b.time):b.format==='指南'?'泊读指南':'翻开一本书')+'</div><h1>'+esc(b.title)+'</h1><p class="clip">'+esc(titleAt(b,b.at))+'</p>'+(b.time?'<div class="resume"><progress aria-label="全书进度" max="'+b.length+'" value="'+(b.done?b.length:b.at)+'"></progress>'+(b.done?'已读完':percent(b,b.at))+'</div>':'')+btn('open',(b.time?'继续阅读':b.format==='指南'?'查看指南':'开始阅读')+icon('arrow'),b.id,'primary')+'</section>':'<section class="hero"><h1>书架空空</h1><p>从本机添加 TXT 或 EPUB</p>'+btn('import','选择文件','','primary')+'</section>'
  if(pref.sort===1)list.sort((a,b)=>b.added-a.added)
  if(pref.sort===2)list.sort((a,b)=>a.title.localeCompare(b.title,'zh'))
  $('#shelf').innerHTML=hero+'<div class="row"><h2>我的书架</h2><span class="count">'+list.length+' 本</span>'+btn('sort',['最近阅读','最新导入','书名排序'][pref.sort]+icon('sort'))+'<button data-act="view" aria-label="切换书架布局">'+icon(pref.list?'grid':'list')+'</button></div><div class="books '+(pref.list?'list':'')+'">'+list.map(b=>{
    let short=Array.from(b.title).slice(0,6).join('')
    return '<div class="book">'+btn('open','<span class="cover" style="background-image:url('+covers[b.art??b.cover]+'.svg)"><b class="'+(short.length>4?'long':'')+'">'+esc(short)+'</b><i>泊</i></span><span class="clip">'+esc(b.title)+'</span><span class="meta">'+(pref.list&&b.author?esc(b.author)+' · ':'')+(b.time?(b.done?'已读完':'已读 '+percent(b,b.at)):(b.format==='原创'?'原创短篇':b.format)+' · '+(b.numbered||b.toc.length)+(b.unit||' 章'))+'</span>',b.id,'open')+'<button class="more" aria-label="管理 '+esc(b.title)+'" data-act="details" data-v="'+b.id+'">'+icon('more')+'</button></div>'
  }).join('')+'</div>'
}
async function seed(){
  for(let i=0;i<samples.length;i++){
    if(await get('books','sample'+i))continue
    const [title,...s]=samples[i],{parts,...meta}=prepare(s[3].map((text,j)=>({text,title:s[j]})))
    await putBook({...meta,title,id:'sample'+i,added:3-i,cover:i,format:'指南',author:'泊读',digest:await digest('bodu-guide-2.1/'+i)},parts)
  }
  save('seeded',true)
}
let job=null,restorePlan=null
async function reload(){
  library=await get('books')
  for(const b of library){
    b.numbered=annotate(b.toc)
    b.chapterStarts=b.toc.map(c=>c.start)
    b.unit=/[节節]/.test(b.toc.find(c=>c.number)?.title||'')?' 节':' 章'
  }
  shelf()
}
function background(payload,signal,progress){
  return new Promise((resolve,reject)=>{
    const w=new Worker('./import-worker.js',{type:'module'})
    let writing=false
    const finish=(cb,x)=>{w.terminate();signal?.removeEventListener('abort',cancel);cb(x)}
    function cancel(){
      if(writing)w.postMessage({cancel:true})
      else finish(reject,new DOMException('已取消','AbortError'))
    }
    signal?.addEventListener('abort',cancel,{once:true})
    w.onmessage=({data})=>{
      if(data.error)return finish(reject,new DOMException(data.error,data.name||'Error'))
      if(data.result||data.hash)return finish(resolve,data.result||data.hash)
      if(data.value>=65)writing=true
      progress?.(data.value,data.label)
    }
    w.onerror=()=>finish(reject,Error('本机处理未完成，请检查可用空间与离线版本。'))
    w.postMessage(payload)
  })
}
async function identify(signal){
  for(const b of library)if(!b.digest){
    if(!b.filename&&b.format==='原创'){b.digest=await migrate(b);continue}
    if(signal?.aborted)throw new DOMException('已取消','AbortError')
    b.digest=await background({legacy:{id:b.id,codec:b.codec}},signal)
  }
}
function importer(){
  sheet('导入书籍','<p>从「文件」选择有权阅读的 TXT 或未加密的文字 EPUB。书籍仅存本机。</p><label>TXT 编码<select id="encoding"><option value="auto">自动识别 · UTF-8 / GB18030 / BOM</option><option value="gb18030">GB18030 / GBK</option><option value="big5">Big5 繁体</option><option value="utf-8">UTF-8</option><option value="utf-16le">UTF-16 LE</option><option value="utf-16be">UTF-16 BE</option></select></label><input id="file" type="file" accept=".txt,.epub,text/plain,application/epub+zip" hidden>'+btn('pick','选择本机文件','','primary')+'<small>每次一本，最大 64 MiB。同一内容只保留一份。</small><p role="status" id="message"></p><div id="importing" hidden><progress max="100" value="0" aria-label="导入进度"></progress>'+btn('cancel','取消导入','','wide')+'</div>')
  $('#file').onchange=async e=>{
    const file=e.target.files[0];if(!file||job)return
    const msg=$('#message'),pick=$('[data-act=pick]'),enc=$('#encoding'),box=$('#importing')
    const update=(value,label)=>{box.firstChild.value=value;msg.textContent=label+' · '+value+'%'}
    job=new AbortController()
    const signal=job.signal
    pick.disabled=enc.disabled=true;box.hidden=false;msg.className='';update(1,'准备导入')
    let completed
    try{
      if(!/\.(txt|epub)$/i.test(file.name)||!file.size)throw Error('请选择非空的 TXT 或 EPUB 文件。')
      if(file.size>67108864)throw Error('文件超过 64 MiB，请先分册。')
      await identify(signal)
      if(signal.aborted)throw new DOMException('已取消','AbortError')
      const cover=library.length%covers.length
      const payload={file,enc:enc.value,cover}
      completed=/\.txt$/i.test(file.name)?await background(payload,signal,update):await ingest(file,enc.value,cover,update,signal)
      update(100,'完成')
      await reload()
    }catch(err){
      if(err.name==='AbortError')msg.textContent='已取消，未添加书籍。'
      else{msg.className='error';msg.textContent=loadingError(err)}
    }finally{job=null;pick.disabled=enc.disabled=false;box.hidden=true;e.target.value=''}
    if(completed)await details(completed.id,completed.duplicate?'已在书架 · 无需重复导入':'已加入书架')
  }
}
const stats=b=>[b.author,b.format,b.codec?.toUpperCase(),summary(b),b.length.toLocaleString()+' 字符'].filter(Boolean).join(' · ')
function summary(b){
  const volumes=new Set(b.toc.map(c=>c.volume).filter(v=>v&&v!=='番外')).size
  const bonus=b.toc.filter(c=>c.volume==='番外').length
  return volumes?volumes+' 卷 · '+(b.numbered||b.toc.length)+b.unit+(bonus?' · '+bonus+' 篇番外':''):b.toc.length+' 章'
}
async function details(id,title='书籍信息'){
  const b=library.find(x=>x.id===id),sample=await get('parts',[id,0])
  const first=b.toc.find(c=>c.ordinal===1)
  sheet(title,'<div class="bookInfo"><span class="cover" style="background-image:url('+covers[b.art??b.cover]+'.svg)"><b>'+esc(Array.from(b.title).slice(0,5).join(''))+'</b><i>泊</i></span><div><h3>'+esc(b.title)+'</h3><small>'+esc(stats(b))+'</small></div></div><p>'+esc(sample.text.slice(0,100))+(sample.text.length>100?'…':'')+'</p>'+btn('open',state(b).time?'继续阅读':'打开阅读',id,'primary')+(first?.start&&!state(b).time?btn('first','跳过卷前内容，从第 1'+b.unit+'读起',id,'wide'):'')+btn('edit','编辑书名、作者与封面',id,'wide')+(b.filename?btn('export','导出原文件',id,'wide'):'')+btn('remove','从本机删除',id,'wide danger'))
}
function edit(id){
  const b=library.find(b=>b.id===id)
  sheet('编辑书籍','<label>书名<input id="name" required maxlength="200" value="'+esc(b.title)+'"></label><label>作者<input id="author" maxlength="100" value="'+esc(b.author||'')+'"></label><label>封面<select id="cover">'+['江上','松林','晚霞','月桥','云阙','芦苇'].map((n,i)=>'<option value="'+i+'">'+n+'</option>').join('')+'</select></label>'+btn('saveBook','保存修改',id,'primary'))
  $('#cover').value=b.art??b.cover
}
function download(blob,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=name
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
async function backup(){
  const area=$('#storageInfo')
  if(area)area.textContent='正在核对本机书籍版本…'
  await identify()
  const data=await snapshot(library,pref)
  const content=JSON.stringify(data)
  if(content.length>8388608)throw Error('记录过多，无法生成可恢复的备份。')
  download(new Blob([content],{type:'application/json'}),'泊读-阅读记录-'+new Date().toISOString().slice(0,10)+'.json')
  if(area)area.textContent='已生成备份，请将 JSON 文件存入「文件」。'+(data.books.length<library.length?'旧版重复副本已合并书签，取最近一次进度。':'')
}
async function previewBackup(file){
  if(!file)return
  try{
    if(file.size>8388608)throw Error('备份文件过大。')
    const raw=JSON.parse(await file.text())
    await identify()
    restorePlan=await matchBackup(raw,library)
    const {matched,skipped}=restorePlan
    sheet('确认恢复','<strong>匹配 '+matched.length+' 本，跳过 '+skipped+' 本</strong><p>合并书签。已有进度和本机设置默认保留。版本或分章不同的书不会写入，请导入同版原书后再试。</p><div class="review">'+matched.map(({b,row})=>'<p>'+esc(b.title)+' · '+row.marks.length+' 个书签<br><small>本机 '+percent(b,state(b).at)+'　备份 '+(row.position?percent(b,row.position.at):'未读')+'</small></p>').join('')+'</div><label class="check"><input id="replacePos" type="checkbox">用备份进度替换已匹配书籍的本机进度</label><label class="check"><input id="replacePrefs" type="checkbox">同时替换本机阅读和书架设置</label>'+btn('apply','确认合并','','primary')+btn('close','取消','','wide'))
  }catch{sheet('无法恢复','<p class="error">文件格式、版本或内容校验未通过。阅读记录未改动，请选择泊读导出的 JSON 备份。</p>'+btn('about','返回设置','','wide'))}
}
async function storageInfo(){
  const label=$('#storageInfo')
  if(!label)return
  try{
    const info=await navigator.storage?.estimate?.()
    const persistent=await navigator.storage?.persisted?.()
    label.textContent=(info?'此站点约占 '+(info.usage/1048576).toFixed(1)+' MB，浏览器配额约 '+(info.quota/1073741824).toFixed(1)+' GB。':'浏览器未提供空间估算。')+(persistent?'已获持久存储。':'仍有被回收的可能，请另存原书和阅读记录。')
    if(label.isConnected&&navigator.storage?.persist&&!persistent)$('#requestSpace').hidden=false
  }catch{label.textContent='无法估算空间，请自行备份。'}
}
function about(){
  sheet('泊读 · 设置','<strong>'+esc($('#status').textContent)+'</strong>'+(update?btn('upgrade','更新并重新载入','','primary'):!$('#status').classList.contains('ready')?btn('retry','联网重新检查','','wide'):'')+'<p id="storageInfo">正在读取本机空间…</p><button id="requestSpace" class="wide" hidden data-act="persist">申请持久存储</button><h3>阅读记录</h3><small>备份进度、书签和设置，不含书籍或摘录。换设备请先导入相同版本的原书。</small><div class="group">'+btn('backup','导出 JSON')+btn('restore','从备份恢复')+'</div><input type="file" accept=".json,application/json" id="backupFile" hidden>'+btn('examples','补回缺少的使用指南','','wide')+btn('night',pref.theme===4?'切换为日间':'切换为夜间','','wide')+'<details><summary>安装到 iPhone</summary><p>通过可信 HTTPS 在 Safari 打开，分享 → 添加到主屏幕 → 作为网页 App 打开。联网从图标启动，等到离线就绪再导入。用飞行模式重开检查。</p></details><p>开源版 2.2 · fflate 0.8.2，© 2023 Arjun Barrett · <a href="vendor/fflate.LICENSE.html" target="_blank" rel="noopener">MIT 许可</a></p>')
  $('#backupFile').onchange=e=>previewBackup(e.target.files[0])
  storageInfo()
}
let width=0,lineStarts=[],neighbors=new Map()
// Each paragraph maps directly to its substring. Newline separators belong to the previous paragraph.
function highlight(at,length){
  if(!CSS.highlights||!window.Highlight||!nodes.length)return
  const relative=at-part.start
  const n=nodes[locate(lineStarts,relative)]
  const i=relative-n.start
  if(i<0||i>=n.node.length)return
  const range=document.createRange()
  range.setStart(n.node,i)
  range.setEnd(n.node,Math.min(n.node.length,i+length))
  CSS.highlights.set('match',new Highlight(range))
}
function column(at){
  if(!nodes.length)return 0
  const n=nodes[locate(lineStarts,Math.max(0,at))]
  const range=document.createRange(),i=Math.min(n.node.length-1,Math.max(0,at-n.start))
  range.setStart(n.node,i);range.setEnd(n.node,i+1)
  const rect=range.getClientRects()[0]
  if(!rect)return 0
  return Math.max(0,Math.floor((rect.left+rect.width/2-paper.getBoundingClientRect().left)/width))
}
function startAt(p){
  if(p<=0)return 0
  if(p>=total)return part.text.length
  if(anchors[p]!=null)return anchors[p]
  let lo=0,hi=part.text.length
  while(lo<hi){
    const mid=(lo+hi)>>1
    if(column(mid)<p)lo=mid+1
    else hi=mid
  }
  return anchors[p]=lo
}
function currentMark(){
  const list=marks();if(!list.length)return null
  const lo=part.start+startAt(pageNo),hi=pageNo+1===total?(book.starts[partNo+1]??book.length):part.start+startAt(pageNo+1)
  return list.find(m=>m.at>=lo&&m.at<hi)
}
// Measure a long chapter one segment at a time, then discard the measurement DOM.
// For a pathological single-chapter book keep using explicit section-local paging.
const pageCounts=new Map()
let layoutKey='',measurement=0
function showCounter(){
  const first=book.toc[part.chapter].first,end=book.toc[part.chapter+1]?.first??book.starts.length
  pageCounts.set(partNo,total)
  let before=0,pages=0
  for(let k=first;k<end;k++){
    if(!pageCounts.has(k)){
      $('#counter').textContent='段 '+(partNo-first+1)+'/'+(end-first)+'　'+(pageNo+1)+' / '+total+' 页'
      return
    }
    if(k<partNo)before+=pageCounts.get(k)
    pages+=pageCounts.get(k)
  }
  $('#counter').textContent=(before+pageNo+1)+' / '+pages+' 页'
}
async function measureChapter(){
  const token=++measurement
  const c=book.toc[part.chapter],end=book.toc[part.chapter+1]?.first??book.starts.length
  if(end-c.first<=1||end-c.first>8)return
  try{
    for(let i=c.first;i<end;i++){
      if(pageCounts.has(i))continue
      await new Promise(resolve=>requestAnimationFrame(resolve))
      if(token!==measurement||!book||book.toc[part?.chapter]!==c)return
      const item=await (neighbors.get(i)||get('parts',[book.id,i]))
      if(token!==measurement||!item||!book||book.toc[part?.chapter]!==c)return
      const probe=document.createElement('article')
      probe.setAttribute('aria-hidden','true')
      probe.style.cssText='position:absolute;visibility:hidden;left:0;top:0;pointer-events:none;width:'+width+'px;--width:'+width+'px'
      probe.append(fragment(item,i))
      page.append(probe)
      pageCounts.set(i,Math.max(1,Math.round(probe.scrollWidth/width)))
      probe.remove()
    }
    showCounter()
  }catch{} // Segment numbering remains usable if measurement was interrupted.
}
function status(){
  const done=partNo===book.starts.length-1&&pageNo===total-1
  save('pos'+book.id,{at:offset,time:Date.now(),done})
  const c=book.toc[part.chapter]
  $('#running').textContent=(c.volume&&c.volume!==c.title?c.volume.split(/[：　]/)[0]+'　·　':'')+c.title
  const count=c.ordinal&&book.numbered?c.ordinal+' / '+book.numbered+book.unit:c.volume==='番外'?'番外':!c.volume&&book.numbered>0?'卷前':(part.chapter+1)+' / '+book.toc.length+' 章'
  $('#chapter').textContent=done?'100% · 全书完':percent(book,offset)+'　·　'+count
  showCounter()
  $('#readingProgress').value=done?1:offset/book.length
  $('#slider').value=done?10000:Math.round(offset/book.length*10000)
  $('#slider').setAttribute('aria-valuetext',done?'全书完':percent(book,offset)+'，'+c.title)
  $('#slider').style.setProperty('--pct',$('#slider').value/100+'%')
  $('[data-act=prev]').disabled=part.chapter===0
  $('[data-act=next]').disabled=part.chapter===book.toc.length-1
  const marked=currentMark(),m=$('[data-act=mark]')
  $('#running').classList.toggle('pinned',!!marked)
  m.setAttribute('aria-pressed',!!marked)
  m.innerHTML=icon('mark',marked?'#ef6137':'none');m.setAttribute('aria-label',marked?'移除书签':'添加书签')
}
function showPage(p,exact){
  pageNo=Math.max(0,Math.min(total-1,p))
  paper.style.transform='translateX('+(-pageNo*width)+'px)'
  offset=exact??part.start+startAt(pageNo)
  status()
}
function layout(at=offset,end=false,keepTurn=false){
  if(!keepTurn)cancelGesture()
  if(!book||!part||reader.hidden)return
  anchors=[]
  width=page.clientWidth
  if(!width)return
  const key=[width,page.clientHeight,pref.font,pref.leading,pref.indent,pref.size].join(':')
  if(key!==layoutKey){layoutKey=key;pageCounts.clear()}
  paper.style.width=width+'px';paper.style.setProperty('--width',width+'px')
  page.scrollLeft=0;paper.style.transform='none'
  total=Math.max(1,Math.round(paper.scrollWidth/width))
  showPage(end?total-1:at===part.start?0:column(at-part.start),end?undefined:at)
  measureChapter()
}
function fragment(item,i,map){
  const c=book.toc[item.chapter],frag=document.createDocumentFragment()
  if(c.first===i){
    const h=document.createElement('h2');h.textContent=c.title;frag.append(h)
  }
  let start=0
  for(const line of item.text.split('\n')){
    if(line){
      const p=document.createElement('p')
      if(start===0&&item.continued)p.className='cont'
      p.textContent=line;frag.append(p);map?.push({start,node:p.firstChild})
    }
    start+=line.length+1
  }
  return frag
}
function installPart(chunk,i){
  part=chunk;partNo=i;nodes=[]
  const next=new Map([[i,chunk]])
  for(const k of [i-1,i+1])if(k>=0&&k<book.starts.length)next.set(k,neighbors.get(k)||get('parts',[book.id,k]).catch(()=>null))
  neighbors=next
  paper.replaceChildren(fragment(chunk,i,nodes))
  lineStarts=nodes.map(n=>n.start)
}
async function go(at,end=false){
  if(!book)return
  page.scrollLeft=0
  CSS.highlights?.delete('match')
  at=Math.max(0,Math.min(book.length-1,Math.floor(at)))
  const i=locate(book.starts,at),seq=++ticket
  if(i!==partNo||!part){
    const chunk=await (neighbors.get(i)||get('parts',[book.id,i]))
    if(seq!==ticket||!book)return
    if(!chunk){back();notice('找不到该段正文，请重新导入');return}
    installPart(chunk,i)
  }
  layout(at,end)
}
async function openBook(id,first=false){
  releaseMotion();close()
  book=library.find(x=>x.id===id)
  pageCounts.clear();pending=[];neighbors.clear();part=null;partNo=-1
  home.hidden=true;reader.hidden=false;reader.className='clean';document.body.className='reading'
  $('#rtitle').textContent=book.title;document.title='阅读中 · 泊读';appearance()
  if(!history.state?.reading)history.pushState({reading:true,id},'','#read')
  previousLocation=null
  const opening=book
  await go(first?book.toc.find(c=>c.ordinal===1)?.start||0:state(book).at)
  if(book!==opening)return
  page.focus({preventScroll:true})
  if(!storage('hinted',false)){notice('点两侧翻页，点中间显示菜单',3600);save('hinted',true)}
}
function back(pop=false){
  releaseMotion()
  pageCounts.clear();pending=[];neighbors.clear();close();ticket++;CSS.highlights?.delete('match');book=part=null;nodes=[];paper.replaceChildren()
  reader.hidden=true;home.hidden=false;document.body.className='';document.title='泊读 · 离线阅读器'
  if(!pop&&history.state?.reading)history.back()
  appearance();shelf()
}
window.onpopstate=e=>{
  const id=e.state?.reading&&e.state.id
  if(id&&library.some(b=>b.id===id)){
    if(book?.id!==id)openBook(id).catch(()=>back(true))
    return
  }
  if(book)back(true)
  if(location.hash==='#read')history.replaceState({},'',location.pathname+location.search)
}
// Page motion never owns reading position. Only the serialized commit below
// can move it. A new tap finishes the old visual transition immediately.
const motion=matchMedia('(prefers-reduced-motion: reduce)')
const effect=()=>motion.matches?'none':pref.turn
const turn=createTurn(reader,page,$('#turnLayer'))
let pending=[],flipping=false,touch=null,suppress=false
function cancelGesture(){
  if(touch)suppress=true
  touch=null;turn.cancel()
}
function releaseMotion(){
  cancelGesture()
  pending=[]
}
motion.addEventListener?.('change',cancelGesture)
window.addEventListener('pagehide',cancelGesture)
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelGesture()})
function layer(dir,y,value,preview,item,index,column){
  turn.mount({mode:effect(),dir,y,value,preview,item,index,column,width,build:fragment})
}
function flip(dir,y=innerHeight*.72,value=0){
  if(!book||!part||dialog.open)return
  pending.push({dir,y,value})
  if(!flipping)drain()
}
async function drain(){
  flipping=true
  try{
    while(pending.length&&part&&book){
      const {dir,y,value}=pending.shift(),next=pageNo+dir
      const crosses=next<0||next>=total
      const i=partNo+dir
      if(crosses&&book.starts[i]===undefined){
        turn.cancel();notice(dir<0?'已经是第一页':'已读完全书');continue
      }
      const seq=ticket,prior=part
      let chunk
      if(crosses){
        chunk=await (neighbors.get(i)||get('parts',[book.id,i]))
        if(seq!==ticket||prior!==part||!book)continue
        if(!chunk)throw Error('missing page')
      }
      reader.classList.add('clean')
      const animate=effect()!=='none'&&!pending.length&&!document.hidden
      if(animate)layer(dir,y,value,false,part,partNo,pageNo)
      else turn.cancel()
      if(crosses){
        ++ticket;CSS.highlights?.delete('match')
        installPart(chunk,i)
        layout(chunk.start,dir<0,true)
      }else showPage(next)
      if(animate)turn.settle(1)
    }
  }catch{turn.cancel();notice('翻页未完成，请重试')}finally{flipping=false}
}
function bookmark(){
  let list=marks(),old=currentMark()
  if(old)list=list.filter(m=>m.at!==old.at)
  else list.push({at:offset,c:part.chapter,text:part.text.slice(offset-part.start,offset-part.start+38)})
  if(!save('marks'+book.id,list))return
  status();notice(old?'已移除书签':'书签已添加')
}
const selected=()=>!!getSelection()?.toString()
const overControl=el=>el.closest('button,nav,input,select,#controls,.rbar,dialog')
function showPreview(t){
  const next=pageNo+t.dir
  const render=(chunk,index,col)=>{
    if(!chunk||touch!==t||dialog.open||t.seq!==ticket||!book||effect()==='none')return
    layer(t.dir,t.contact,t.progress,true,chunk,index,col)
    t.mounted=true
  }
  if(next>=0&&next<total)render(part,partNo,next)
  else{
    const i=partNo+t.dir
    if(book.starts[i]===undefined)return
    Promise.resolve(neighbors.get(i)||get('parts',[book.id,i])).then(chunk=>render(chunk,i,t.dir>0?0:-1)).catch(()=>{})
  }
}
reader.addEventListener('touchstart',e=>{
  suppress=false
  if(e.touches.length!==1||overControl(e.target)||dialog.open||!part||selected()){
    const blocked=!!touch||e.touches.length!==1||selected()
    cancelGesture();suppress=blocked;return
  }
  cancelGesture()
  const t=e.touches[0],now=performance.now()
  touch={x:t.clientX,y:t.clientY,time:now,seq:ticket,last:now,lastX:t.clientX,velocity:0,
    edge:t.clientX<=20||t.clientX>=innerWidth-20,dir:0,progress:0}
},{passive:true})
reader.addEventListener('touchmove',e=>{
  const t=touch
  if(!t||t.edge)return
  if(e.touches.length!==1||dialog.open||t.seq!==ticket||selected()){cancelGesture();return}
  const x=e.touches[0].clientX,dx=x-t.x,dy=e.touches[0].clientY-t.y,now=performance.now()
  if(!t.dir){
    if(Math.hypot(dx,dy)<9)return
    if(Math.abs(dx)<1.35*Math.abs(dy)||now-t.time>520){cancelGesture();return}
    t.dir=dx<0?1:-1
    reader.classList.add('clean')
  }
  if(e.cancelable)e.preventDefault()
  suppress=true
  t.contact=t.y+dy*.65
  t.progress=Math.max(0,Math.min(.99,-dx*t.dir/innerWidth))
  t.velocity=(t.lastX-x)*t.dir/Math.max(8,now-t.last)
  t.last=now;t.lastX=x
  if(effect()==='none')return
  if(!t.started){t.started=true;showPreview(t)}
  else if(t.mounted)turn.move(t.progress,t.contact)
},{passive:false})
reader.addEventListener('touchcancel',()=>{
  if(touch?.mounted)turn.settle(0)
  touch=null;suppress=true
},{passive:true})
reader.addEventListener('touchend',e=>{
  const t=touch
  if(!t)return
  touch=null
  const end=e.changedTouches[0],dx=end.clientX-t.x,dy=end.clientY-t.y,now=performance.now()
  const long=!t.dir&&now-t.time>520
  suppress=!!t.dir||long||Math.hypot(dx,dy)>10
  const dir=t.dir||(dx<0?1:-1),dist=-dir*dx
  const quick=(now-t.last<100&&t.velocity>.42)||now-t.time<185
  const enough=dist>=Math.min(106,innerWidth*.21)||(dist>=36&&quick)
  if(!t.edge&&!long&&!selected()&&enough&&Math.abs(dx)>1.2*Math.abs(dy)&&t.seq===ticket){
    flip(dir,t.contact??t.y,t.mounted?t.progress:0)
  }else if(t.mounted)turn.settle(0)
},{passive:true})
reader.onclick=e=>{
  if(overControl(e.target)||selected()||dialog.open)return
  if(suppress&&e.detail>0){suppress=false;return}
  const x=e.clientX/innerWidth
  if(x<.3||x>.7)flip(x<.3?-1:1,e.clientY)
  else{cancelGesture();reader.classList.toggle('clean')}
}
document.addEventListener('keydown',e=>{
  if(!book||dialog.open||selected()||e.target.matches('input,select')||e.altKey||e.ctrlKey||e.metaKey)return
  if(['ArrowLeft','ArrowRight','PageUp','PageDown'].includes(e.key)){e.preventDefault();flip(['ArrowLeft','PageUp'].includes(e.key)?-1:1)}
  if(e.key==='Escape'){if(!reader.classList.contains('clean')){reader.classList.add('clean');page.focus({preventScroll:true})}else back()}
  if([' ','Enter'].includes(e.key)&&!e.target.closest('button')){cancelGesture();e.preventDefault();reader.classList.toggle('clean')}
  if(e.key==='Tab')reader.classList.remove('clean')
})
new ResizeObserver(()=>layout()).observe(page)
document.fonts?.addEventListener('loadingdone',()=>{pageCounts.clear();layout()})
let previousLocation=null
function navigate(at){
  releaseMotion()
  if(at!==offset)previousLocation=offset
  return go(at)
}
const slider=$('#slider')
slider.oninput=()=>{slider.style.setProperty("--pct",slider.value/100+"%");const pos=Math.min(book.length-1,Math.floor(slider.value/10000*book.length));notice(titleAt(book,pos)+' · '+percent(book,pos),900)}
slider.onchange=()=>navigate(slider.value/10000*book.length)
function volumes(){
  const groups=new Map()
  book.toc.forEach((c,i)=>{
    const key=c.volume||''
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(i)
  })
  return [...groups].map(([name,rows])=>({name:name||'卷前',rows}))
}
function chooseVolume(groups,idx,all=false){
  return '<select id="volume" aria-label="选择分卷">'+(all?'<option value="-1">全书</option>':'')+groups.map((g,i)=>'<option value="'+i+'" '+(i===idx?'selected':'')+'>'+esc(g.name)+' · '+g.rows.length+'</option>').join('')+'</select>'
}
function jump(){
  const groups=volumes(),idx=groups.findIndex(g=>g.rows.includes(part.chapter))
  sheet('阅读进度','<strong>'+esc(book.toc[part.chapter].title)+'</strong><p>全书 '+percent(book,offset)+'　·　字位 '+(offset+1).toLocaleString()+' / '+book.length.toLocaleString()+'</p>'+(groups.length>1?chooseVolume(groups,idx,true):'')+'<label><span id="jumpHint"></span><input required id="num" type="number" inputmode="numeric" min="1"></label>'+btn('toNum','跳转','','primary')+(previousLocation!==null?btn('goto','回到跳转前 · '+percent(book,previousLocation),previousLocation,'wide'):'')+btn('goto','回到全书开头',0,'wide'))
  const volume=$('#volume'),num=$('#num')
  function changeGroup(){
    const rows=volume&&volume.value!=='-1'?groups[+volume.value].rows:null
    num.max=rows?.length||book.toc.length
    num.value=rows?Math.max(1,rows.indexOf(part.chapter)+1):part.chapter+1
    $('#jumpHint').textContent=(rows?'卷内':'全书')+'顺序（1 – '+num.max+'）'
    $('[data-act=toNum]').onclick=async()=>{
      if(!num.reportValidity())return
      const c=book.toc[rows?rows[num.value-1]:num.value-1]
      close();reader.classList.add('clean');await navigate(c.start)
    }
    num.onkeydown=e=>{if(e.key==='Enter')$('[data-act=toNum]').click()}
  }
  if(volume)volume.onchange=changeGroup
  changeGroup()
}
function toc(tab=0){
  const groups=volumes(),idx=groups.findIndex(g=>g.rows.includes(part.chapter))
  const all=book.toc.map((_,i)=>i)
  sheet('目录与书签','<div class="group">'+btn('toc','目录 '+(book.numbered||book.toc.length),'',tab?'':'chosen')+btn('marks','书签 '+marks().length,'',tab?'chosen':'')+'</div><div id="chapters"></div>')
  if(tab){
    $('#chapters').innerHTML=marks().sort((a,b)=>a.at-b.at).map(m=>entry('goto',m.at,book.toc[m.c].title,percent(book,m.at)+'　'+(m.text||'字位 '+(m.at+1)))).join('')||'<p>点阅读页右上角的书签图标即可添加。</p>'
    return
  }
  const grouped=groups.length>1
  $('#chapters').innerHTML='<div id="tocHead">'+(grouped?chooseVolume(groups,idx,true):'')+'<div class="filter"><input type="search" aria-label="搜索章节" spellcheck="false" autocomplete="off" autocorrect="off" id="filter" placeholder="搜章名或输入节号">'+btn('current','当前章')+'</div><small id="hint"></small></div><div id="matches"></div>'
  const filter=$('#filter'),volume=$('#volume'),out=$('#matches')
  function draw(start=0){
    const q=filter.value.trim().toLowerCase(),group=groups[volume?.value]
    const source=group?.rows||all
    const rows=q?source.filter((i,j)=>{
      const c=book.toc[i]
      return /^\d+$/.test(q)?(group?(c.number??j+1):i+1)===+q:c.title.toLowerCase().includes(q)
    }):source
    const current=rows.indexOf(part.chapter)
    if(start===-1)start=Math.max(0,Math.floor(current/80)*80)
    start=Math.min(Math.max(0,start),Math.max(0,rows.length-1))
    $('#hint').textContent=rows.length?(start+1)+' – '+Math.min(rows.length,start+80)+' / '+rows.length+(group?'　·　卷内查找':'　·　全书查找'):'没有匹配章节'
    out.innerHTML=(start?btn('batch','前 80 条',Math.max(0,start-80),'wide'):'')+rows.slice(start,start+80).map(i=>{
      const c=book.toc[i]
      return entry('goto',c.start,c.title,grouped&&!group?c.volume||'卷前':'',i===part.chapter)
    }).join('')+(start+80<rows.length?btn('batch','后 80 条',start+80,'wide'):'')
    const active=out.querySelector('.active')
    if(active)active.setAttribute('aria-current','location')
    out.scrollTop=active&&!q?active.offsetTop-out.clientHeight*.38:0
    if(active&&!q){
      const reveal=()=>{
        if(!dialog.open||!active.isConnected)return
        const bottom=Math.min(dialog.getBoundingClientRect().bottom,innerHeight)
        const over=active.getBoundingClientRect().bottom-bottom+8
        if(over>0)dialog.scrollTop+=over
      }
      reveal()
      requestAnimationFrame(reveal)
    }
  }
  $('#chapters').onclick=e=>{
    const b=e.target.closest('button')
    if(b?.dataset.act==='batch')draw(+b.dataset.v)
    if(b?.dataset.act==='current'){filter.blur();if(volume)volume.value=idx;filter.value='';draw(-1)}
  }
  filter.oninput=()=>draw()
  if(volume)volume.onchange=()=>{filter.value='';draw()}
  draw(-1)
}
function find(full){
  sheet(full?'全文搜索':'搜索书架','<input type="search" id="query" spellcheck="false" autocomplete="off" autocorrect="off" aria-label="搜索关键词" maxlength="80" enterkeyhint="search" placeholder="'+(full?'输入书中原文':'输入书名或作者')+'">'+(full?btn('run','搜索全书','','primary'):'')+'<div id="results"></div>')
  const q=$('#query')
  if(full){
    q.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter')search()}
    q.oninput=()=>{worker?.terminate();$('#results').replaceChildren()}
  }else{
    q.oninput=()=>{$('#results').innerHTML=library.filter(b=>(b.title+b.author).toLowerCase().includes(q.value.trim().toLowerCase())).map(b=>entry('open',b.id,b.title,b.author)).join('')||'<p>书架中没有匹配项</p>'}
    q.oninput()
  }
  q.focus()
}
function search(limit=100){
  const q=$('#query'),query=q.value.trim().replace(/[A-Z]/g,x=>x.toLowerCase())
  if(!query){q.focus();return}
  q.blur()
  worker?.terminate()
  const result=$('#results')
  result.textContent='正在查找…'
  worker=new Worker('./search.js',{type:'module'})
  worker.onerror=()=>result.textContent='无法启动搜索，请检查浏览器版本或离线缓存。'
  worker.onmessage=({data})=>{
    if(data.error)result.textContent=data.error
    else if(data.results){
      result.innerHTML='<small>'+(data.more?'至少 ':'共 ')+data.results.length+' 处匹配</small>'+data.results.map(r=>entry(r.title?'goto':'match',r.offset,[book.toc[r.chapter].volume,book.toc[r.chapter].title].filter(Boolean).join(' · '),r.snippet)).join('')+(data.more?btn('run','显示更多',limit+100,'wide'):'')
      worker.terminate()
    }else result.textContent=(data.fresh?'正在建立本机索引 ':'正在查找 ')+data.progress+'%'
  }
  worker.postMessage({id:book.id,query,limit})
}
function settings(){
  function group(key,label,opts){
    return '<div class="group"><span>'+label+'</span>'+opts.map(([v,t])=>btn('set',t,key+':'+v,pref[key]===v?'chosen':'')).join('')+'</div>'
  }
  const turns='<div class="group turns" role="group" aria-label="翻页方式"><span>翻页</span>'+
    [['paper','仿真翻页'],['slide','滑动'],['none','无动画']].map(([v,t])=>btn('turn',t,v,pref.turn===v?'chosen':'')).join('')+'</div>'+
    (motion.matches?'<small>系统已开启减少动态效果，翻页动画已暂停。</small>':'')
  sheet('阅读设置','<label class="group"><span>亮度</span>'+icon('night')+'<input id="brightness" aria-label="阅读亮度" type="range" min="40" max="100" value="'+pref.brightness+'">'+icon('day')+'</label><div class="group"><span>字号</span>'+btn('size','A −',-1)+'<b>'+pref.size+'</b>'+btn('size','A ＋',1)+'</div><div class="group"><span>背景</span>'+themes.map(([name,bg],i)=>'<button style="background:'+bg+'" aria-label="'+name+'" data-act="set" data-v="theme:'+i+'" class="swatch '+(pref.theme===i?'chosen':'')+'">'+(pref.theme===i?'✓':'')+'</button>').join('')+'</div>'+group('font','字体',[[0,'黑体'],[1,'宋体'],[2,'楷体']])+group('leading','行距',[[1.55,'紧凑'],[1.85,'标准'],[2.15,'宽松']])+group('pad','边距',[[14,'窄'],[23,'标准'],[36,'宽']])+group('indent','缩进',[[0,'不缩进'],[2,'首行两字']])+turns+'<small>轻点左右两侧或横滑翻页，轻点中间显示菜单。亮度仅调节阅读页，字体以设备可用字库为准。</small>')
  for(const b of panel.querySelectorAll('[data-act=set],[data-act=turn]'))b.setAttribute('aria-pressed',b.classList.contains('chosen'))
  $('#brightness').oninput=e=>{pref.brightness=Number(e.target.value);save('pref',pref);appearance()}
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-act]');if(!b||b.disabled)return
  const {act,v}=b.dataset
  try{
    switch(act){
      case 'import':importer();break
      case 'pick':$('#file').click();break
      case 'close':close();break
      case 'about':about();break
      case 'examples':await seed();await reload();close();break
      case 'view':pref.list=!pref.list;save('pref',pref);shelf();break
      case 'sort':pref.sort=(pref.sort+1)%3;save('pref',pref);shelf();break
      case 'find':find(false);break
      case 'details':await details(v);break
      case 'export':{
        const file=await get('files',v)
        download(file,library.find(b=>b.id===v).filename);break
      }
      case 'remove':sheet('确认删除？','<p>将删除《'+esc(library.find(b=>b.id===v).title)+'》的本机副本、书签和进度。原始文件不受影响。</p>'+btn('delete','确认删除',v,'wide danger')+btn('close','取消','','wide'));break
      case 'delete':await erase(v);for(const k of ['marks','pos'])records.removeItem(k+v);await reload();close();break
      case 'first':await openBook(v,true);break
      case 'open':await openBook(v);break
      case 'back':back();break
      case 'mark':bookmark();break
      case 'toc':toc();break
      case 'marks':toc(1);break
      case 'search':find(true);break
      case 'run':search(Number(v)||100);break
      case 'jump':jump();break
      case 'cancel':job?.abort();break
      case 'edit':edit(v);break
      case 'saveBook':{
        const title=$('#name').value.trim()
        if(!title){$('#name').value='';$('#name').reportValidity();break}
        await patchBook(v,{title,author:$('#author').value.trim(),cover:(+$('#cover').value)%3,art:+$('#cover').value})
        await reload();close();notice('书籍信息已更新');break
      }
      case 'backup':await backup();break
      case 'restore':$('#backupFile').click();break
      case 'apply':{
        if(!restorePlan)return
        const settings=$('#replacePrefs').checked
        applyRestore(restorePlan,$('#replacePos').checked,settings)
        if(settings)Object.assign(pref,restorePlan.preferences)
        restorePlan=null;close();appearance();shelf();notice('已合并匹配的阅读记录');break
      }
      case 'persist':{
        const granted=await navigator.storage.persist()
        if($('#storageInfo'))$('#storageInfo').textContent=granted?'已获持久存储，仍建议保留备份。':'浏览器未授予持久存储，请另存备份。'
        b.hidden=granted;break
      }
      case 'retry':location.reload();break
      case 'match':{const size=$('#query').value.trim().length;close();reader.classList.add('clean');await navigate(Number(v));highlight(Number(v),size);break}
      case 'goto':close();reader.classList.add('clean');await navigate(Number(v));break
      case 'prev':case 'next':await navigate(book.toc[part.chapter+(act==='prev'?-1:1)].start);break
      case 'type':settings();break
      case 'turn':{
        pref.turn=v;save('pref',pref)
        for(const el of panel.querySelectorAll('[data-act=turn]')){
          const on=el===b
          el.classList.toggle('chosen',on);el.setAttribute('aria-pressed',on)
        }
        break
      }
      case 'night':case 'size':case 'set':{
        if(act==='size')pref.size=Math.min(34,Math.max(15,pref.size+Number(v)))
        else if(act==='night')pref.theme=pref.theme===4?pref.day:4
        else{const [key,val]=v.split(':');pref[key]=Number(val)}
        if(pref.theme!==4)pref.day=pref.theme
        save('pref',pref);appearance();layout()
        if(act!=='night'){
          const y=dialog.scrollTop
          settings();dialog.scrollTop=y
          panel.querySelector('[data-act="'+act+'"][data-v="'+v+'"]')?.focus({preventScroll:true})
        }
        else if(!book)close()
        break
      }
      case 'upgrade':update?.postMessage('activate');break
    }
  }catch(err){
    if(dialog.open){const msg=document.createElement('p');msg.className='error';msg.textContent=loadingError(err);panel.append(msg)}
    else notice(loadingError(err))
  }
})
async function offline(){
  const label=$('#status')
  if(!navigator.serviceWorker){label.textContent='离线不可用 · 请使用可信 HTTPS 或本机地址';return}
  let existing=!!navigator.serviceWorker.controller,ready=false,failed=false,reg,incomplete=false,seq=0
  const paint=()=>{
    label.classList.toggle('ready',ready)
    const state=ready?(navigator.onLine?'离线就绪':'当前离线'):'缓存未就绪'
    const detail=update?'有新版本':incomplete?'缓存不完整，联网后重试':failed?(ready?'更新失败，已保留旧版':'联网后点击重试'):ready?'仅存本机':'正在检查'
    label.textContent=state+' · '+detail
  }
  const check=setTimeout(()=>{if(!ready){failed=true;paint()}},12000)
  function inspect(){
    update=reg?.waiting||null
    if(update)failed=false
    paint()
  }
  async function verify(){
    const active=reg?.active
    if(!active)return
    const token=++seq
    const ok=await new Promise(resolve=>{
      const channel=new MessageChannel()
      const finish=ok=>{clearTimeout(timer);channel.port1.close();resolve(ok)}
      const timer=setTimeout(()=>finish(false),8000)
      channel.port1.onmessage=e=>finish(e.data?.complete===true)
      try{active.postMessage({type:'verify',repair:navigator.onLine},[channel.port2])}
      catch{finish(false)}
    })
    if(token!==seq)return
    clearTimeout(check)
    ready=ok;incomplete=!ok;inspect()
  }
  function watch(){
    const installing=reg.installing
    if(!installing)return
    installing.addEventListener('statechange',()=>{
      if(installing.state==='redundant'&&!reg.waiting)failed=true
      if(installing.state==='installed')setTimeout(inspect,0)
      paint()
    })
  }
  window.addEventListener('online',()=>{paint();verify();reg?.update().catch(()=>{})})
  window.addEventListener('offline',()=>{paint();verify()})
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)verify()})
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(existing){location.reload();return}
    existing=true
  })
  try{
    try{reg=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})}
    catch(error){
      reg=await navigator.serviceWorker.getRegistration('./')
      if(!reg?.active||reg.scope!==new URL('./',location.href).href)throw error
    }
    reg.onupdatefound=watch;watch()
    await navigator.serviceWorker.ready
    inspect();await verify()
  }catch{clearTimeout(check);failed=true;paint()}
}
// Older standalone WebKit places white icons over a transparent top inset.
const iosVersion=/OS (\d+)_(\d+)/.exec(navigator.userAgent)
if(navigator.standalone&&iosVersion&&(+iosVersion[1]<26||(+iosVersion[1]===26&&!+iosVersion[2]))){
  document.documentElement.toggleAttribute('data-legacy-bar',true)
}
appearance();offline()
if(location.hash==='#read')history.replaceState({},'',location.pathname+location.search)
try{if(!storage('seeded',false))await seed();await reload()}
catch(e){$('#shelf').textContent='无法打开本机书架，请检查站点存储权限与可用空间。'+loadingError(e)}
