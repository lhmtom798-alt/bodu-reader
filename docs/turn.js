// A single temporary face covers the live page. During a drag it is the
// destination. After release it is the old page, so reading state can be
// saved immediately without ever committing a cancelled gesture.
const clamp=(n,min=0,max=1)=>Math.max(min,Math.min(n,max))
export function createTurn(reader,page,layer){
  layer.innerHTML=`<div class="turnLeaf"><div class="turnWindow"></div></div>
  <svg class="turnCurl" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="fall" gradientUnits="userSpaceOnUse">
        <stop stop-color="#130f0a" stop-opacity=".34"/><stop offset=".28" stop-color="#130f0a" stop-opacity=".17"/>
        <stop offset="1" stop-color="#130f0a" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="bend" gradientUnits="userSpaceOnUse">
        <stop stop-opacity=".10"/><stop offset=".16" stop-opacity=".015"/>
        <stop offset=".52" stop-color="white" stop-opacity=".11"/><stop offset=".77" stop-color="white" stop-opacity=".23"/>
        <stop offset=".92" stop-opacity=".045"/><stop offset="1" stop-opacity=".18"/>
      </linearGradient>
      <linearGradient id="lip" gradientUnits="userSpaceOnUse">
        <stop stop-opacity="0"/><stop offset="1" stop-opacity=".19"/>
      </linearGradient>
    </defs>
    <path fill="url(#fall)"/><path fill="url(#lip)"/>
    <path style="fill:var(--paper)"/><path fill="url(#bend)"/>
    <path stroke="#fff" stroke-opacity=".38" fill="none" stroke-width=".8"/>
  </svg><div class="turnInk"><div><div class="turnWindow"></div></div></div>`
  const leaf=layer.firstElementChild,windowEl=leaf.firstElementChild,svg=layer.querySelector('svg')
  const ink=layer.lastElementChild,reflected=ink.firstElementChild,imprint=reflected.firstElementChild
  const [shade,lip,back,light,rim]=svg.querySelectorAll('path')
  const [cast,roll,under]=svg.querySelectorAll('linearGradient')
  let raf=0,model=null,article=null,chunk=null
  const put=(el,d)=>el.setAttribute('d',d)
  function gradient(el,x1,x2,slope,mid){
    el.setAttribute('x1',x1);el.setAttribute('x2',x2)
    el.setAttribute('y1',mid);el.setAttribute('y2',mid-(x2-x1)*slope)
  }
  function curl(progress){
    const {w,h,dir,preview,origin,dark}=model
    const k=Math.sin(Math.PI*progress)
    const amount=dir>0?1-progress:progress
    const b=Math.min(w*.31,h*.38,180)*k
    const lean=(.5-origin)*1.66*b
    const bow=b*.12
    const center=w*amount
    // A tilted quadratic crease. The free corner lifts farther at the
    // contact end. Cast and contact shadows lie on different paper faces.
    const upper=center-lean*.5-bow,lower=center+lean*.5-bow
    const control=center+bow
    const far=upper-b-lean*.32,near=lower-b+lean*.32
    const middle=control-b*.94
    const half=h*.5
    const edge='M'+upper+' 0 Q'+control+' '+half+' '+lower+' '+h
    const flap=edge+' L'+near+' '+h+' Q'+middle+' '+half+' '+far+' 0Z'
    const shadow=Math.max(.1,b*.45),contact=Math.max(.1,b*.18)
    put(shade,edge+' l'+shadow+' 0 Q'+(control+shadow)+' '+half+' '+(upper+shadow)+' 0Z')
    put(lip,'M'+far+' 0 Q'+middle+' '+half+' '+near+' '+h+' l-'+contact+' 0 Q'+(middle-contact)+' '+half+' '+(far-contact)+' 0Z')
    put(back,flap);put(light,flap)
    put(rim,'M'+far+' 0 Q'+middle+' '+half+' '+near+' '+h)
    gradient(cast,center-bow,center+shadow-bow,lean/h,half)
    gradient(roll,center-b,center,lean/h,half)
    gradient(under,center-b-bow-contact,center-b*.98,lean*1.64/h,half)
    light.style.opacity=dark?'.43':'1'
    rim.style.opacity=dark?'.23':'.84'
    svg.style.opacity=Math.min(1,k*10)
    const side=(dir>0)===preview?'100%':'0%'
    const points=[side+' 0'],flapEdges=[],outerEdges=[]
    for(let i=0;i<=16;i++){
      const t=i/16
      const x=upper*(1-t)*(1-t)+2*control*t*(1-t)+lower*t*t
      const vertex=x.toFixed(2)+'px '+(100*t)+'%'
      points.push(vertex)
      if(!ink.hidden){
        const f=far*(1-t)*(1-t)+2*middle*t*(1-t)+near*t*t
        flapEdges.push(f.toFixed(2)+'px '+(100*t)+'%')
        outerEdges.push(vertex)
      }
    }
    if(!ink.hidden){
      // Ink showing through the reverse of the folded sheet. Keep the
      // reverse edge attached to the curl, independent of travel direction.
      ink.style.clipPath='polygon('+flapEdges.concat(outerEdges.reverse()).join(',')+')'
      reflected.style.transform='matrix(-.89,0,'+((near-far)/h)+',1,'+(far+.89*w)+',0)'
    }
    leaf.style.clipPath='polygon('+points.join(',')+','+side+' 100%)'
  }
  function paint(value){
    const {dir,preview,w,mode}=model
    const p=model.value=clamp(value)
    if(mode==='paper')curl(p)
    else{
      const old=-dir*p*w,next=dir*(1-p)*w
      leaf.style.transform='translate3d('+(preview?next:old)+'px,0,0)'
      page.style.transform='translate3d('+(preview?old:next)+'px,0,0)'
    }
  }
  function cancel(){
    cancelAnimationFrame(raf);raf=0;model=null
    layer.hidden=true
    page.style.transform=leaf.style.transform=leaf.style.clipPath=''
    windowEl.replaceChildren();imprint.replaceChildren();chunk=article=null
  }
  // Build the duplicate once per gesture, never in an animation frame.
  function mount({mode,dir,y,preview,item,build,index,column,width,value}){
    if(model&&!model.preview)cancel()
    cancelAnimationFrame(raf);raf=0
    const w=reader.clientWidth,h=reader.clientHeight
    model={mode,dir,preview,w,h,origin:clamp(y/h,.08,.92),dark:document.documentElement.dataset.theme==='night'}
    layer.dataset.mode=mode
    layer.hidden=false
    if(chunk!==item||!article){
      chunk=item
      if(!preview){
        article=page.firstElementChild.cloneNode(true)
        article.removeAttribute('id')
      }else{
        article=document.createElement('article')
        article.append(build(item,index))
      }
      windowEl.replaceChildren(article)
    }
    article.style.width=width+'px';article.style.setProperty('--width',width+'px')
    if(column<0)column=Math.max(0,Math.round(article.scrollWidth/width)-1)
    article.style.transform='translateX('+(-column*width)+'px)'
    if(mode==='paper'&&!imprint.firstChild){
      const face=(dir>0)===preview?page.firstElementChild:article
      // Bound extra layout work for unusually dense manuscripts.
      if(face.childElementCount<200&&face.textContent.length<6400){
        const copy=face.cloneNode(true)
        copy.removeAttribute('id')
        imprint.replaceChildren(copy)
      }
    }
    ink.hidden=mode!=='paper'||!imprint.firstChild
    paint(value)
  }
  function move(value,y){
    if(!model?.preview)return
    model.origin=clamp(y/model.h,.08,.92)
    model.target=value
    if(!raf)raf=requestAnimationFrame(()=>{raf=0;paint(model.target)})
  }
  function settle(to){
    if(!model)return
    cancelAnimationFrame(raf)
    const from=model.value,distance=Math.abs(to-from)
    if(distance<.005){cancel();return}
    const start=performance.now(),duration=to?(model.mode==='slide'?190:262)*Math.sqrt(distance):Math.min(178,75+200*distance)
    function step(now){
      const t=clamp((now-start)/duration)
      if(t>=1){cancel();return}
      const eased=to&&from<.01?t*t*(3-2*t):1-(1-t)**3
      paint(from+(to-from)*eased)
      raf=requestAnimationFrame(step)
    }
    raf=requestAnimationFrame(step)
  }
  return {mount,move,cancel,settle}
}
