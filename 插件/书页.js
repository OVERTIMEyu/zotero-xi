// LitMTrans 2.1.10 owns the scene and gestures. Xi supplies in-memory page textures.
var XiBook=class {
 constructor(study,left,right,pages,restore){
   this.study=study;this.p=study.p;this.pages=pages;this.restore=restore;
   this.volumes={source:left,translation:right};this.frames=[];this.maps=new Map();
 }
 async frame(src,host,css){
   const p=this.p,frame=p.doc.createXULElement("browser");
   frame.setAttribute("type","content");frame.setAttribute("maychangeremoteness","true");
   frame.style.cssText=css;this.frames.push(frame);host.append(frame);
   const url="chrome://xireader/content/"+src;
   frame.setAttribute("src",url);
   for(let i=0;i<120&&!this.dead;i++){
     const d=frame.contentDocument;
     if(d?.documentURI===url&&d.body&&d.readyState==="complete")return frame;
     await new Promise(r=>p.win.setTimeout(r,35));
   }
   throw Error("无法初始化书页视图");
 }
 async start(){
   const p=this.p,s=this.study,n=this.pages.length,paired=!!this.volumes.translation;
   const frame=this.view=await this.frame("book/index.xhtml",s.book,"position:absolute;inset:0;width:100%;height:100%;z-index:5;border:none");
   const w=frame.contentWindow.wrappedJSObject||frame.contentWindow,reader=this.reader=w.LitMTransBookReader;
   const overlay=frame.contentDocument.getElementById("book-reader-overlay");
   // Bound texture memory for large or high-DPI windows.
   reader.maxPageWidth=Math.min(reader.maxPageWidth,2304);
   reader.mount(overlay,{
     getInfo:()=>({sourcePageCount:n,translationPageCount:paired?n:0,translationAvailable:paired}),
     renderPage:opts=>this.render(opts),
     readingBox:(page,pt,pane)=>this.find({page,point:pt,pane})?.box,
     previewMedia:loc=>{
       const hit=this.find(loc);
       if(!hit?.image)return false;
       s.preview(hit.image);return true;
     },
     highlight:loc=>this.highlight(loc),
     onExit:()=>s.exit(),onSwitchToNormal:()=>{Zotero.Prefs.set("yidu.normal",true);this.close();}
   });
   this.onKey=e=>{if(!this.dead)s.key(e);};
   frame.contentWindow.addEventListener("keydown",this.onKey,true);
   reader.applyTheme({background:p.host.style.getPropertyValue("--paper")});
   await reader.open({initialPage:this.pages.indexOf(s.bookPage)+1,contentMode:paired?"paired":"source",hasTranslation:paired,allowPaired:paired,pageCountHint:n,translationPageCountHint:paired?n:0});
   if(!reader.renderer)throw Error(reader.ui.statusEl.textContent||"WebGL 不可用");
   if(!this.dead)frame.focus();
 }
 close(){
   if(this.dead)return;
   this.dead=true;
   const i=(this.reader?.currentPage||1)-1;
   if(this.onKey)this.view?.contentWindow?.removeEventListener("keydown",this.onKey,true);
   try{this.reader?.dispose();}catch(e){Zotero.debug(String(e));}
   for(const frame of this.frames)frame.remove();
   this.maps.clear();
   if(this.study.scene===this){
     this.study.scene=null;this.restore(i);
   }
 }
 find({page,point,pane}){
   const items=this.maps.get(pane+page)||[];
   return point?items.find(it=>bridge(this.p.win).SH.contains(it.box,point,.002)):items[0];
 }
 highlight(loc){
   if(!loc||Zotero.Prefs.get("yidu.sentence")===false)return;
   const hit=this.find(loc);if(!hit||hit.image)return;
   const tr=this.maps.get("translation"+loc.page)?.find(it=>it.id===hit.id);
   const src=this.maps.get("source"+loc.page)?.find(it=>it.id===hit.id);
   if(!tr||!src)return;
   const {SH}=bridge(this.p.win);
   for(const pair of SH.pairs(src.text,tr.text)){
     const rects=(it,start,end)=>it.lines.filter(l=>l.at>=start&&l.at<end).map(l=>l.rect);
     const marks={source:rects(src,pair.sourceStart,pair.sourceEnd),translation:rects(tr,pair.start,pair.end)};
     if(marks[loc.pane].some(r=>SH.contains(r,loc.point,.002)))return marks;
   }
 }
 async render({pane,pageNumber,maxWidth}){
   const p=this.p,num=this.pages[pageNumber-1];
   if(this.dead||num==null)return;
   try{
     const sheet=this.volumes[pane]?.querySelector('[data-page="'+num+'"]');
     if(!sheet)return;
     if(pane==="source"){
       try{
         const native=await this.original(num,maxWidth,pageNumber);
         if(native?.dataURL)return native;
       }catch(e){Zotero.debug("息 · 改用重排原文 "+e);}
     }
     // Serialize snapshots so a background prefetch never replaces a visible page.
     const run=()=>this.snapshot(sheet,pane,pageNumber,maxWidth);
     this.queue=(this.queue||Promise.resolve()).then(run,run);
     return await this.queue;
   }catch(e){
     if(!this.dead){
       this.study.bookError=String(e);Zotero.logError(e);this.close();
       this.study.normalStatus("书页加载失败，已切换普通模式");
     }
   }
 }
 async original(num,width,key){
   const p=this.p,{c}=bridge(p.win),sync=p.sync;
   const renderer=c.deepSeekWebProvider?.pageRenderer||c.layout?.lineService?.renderer;
   if(!renderer)return;
   const view=sync.viewer.getPageView(num)?.viewport;
   if(!view||view.rotation)return;
   const result=await renderer.renderPage(p.rt,num+1,{bookWidth:width,scale:width/612,nativeColors:true,returnDataURL:true});
   if(this.dead||!result?.dataURL)return;
   if(!this.maps.has("source"+key)){
     const data=await sync.viewer.pdfDocument.getPageData(Components.utils.cloneInto({pageIndex:num},sync.pdf));
     if(this.dead)return;
     const {SH}=bridge(p.win),blocks=new Map();
     for(const row of sync.rows){
       const b=row.b;
       if(b.page!==num)continue;
       if(!blocks.has(b.idx))blocks.set(b.idx,{box:b.box,id:String(b.idx),image:null,text:"",lines:[]});
       blocks.get(b.idx).image??=row.el.querySelector("img");
     }
     // PDF.js lives across a window boundary. Convert each glyph just once.
     const items=[...blocks.values()],w=view.width,h=view.height;
     let at=0,slice=p.win.performance.now();
     for(const ch of data.chars){
       if(++at%128===0&&p.win.performance.now()-slice>10){
         await new Promise(done=>p.win.setTimeout(done,0));
         if(this.dead)return;
         slice=p.win.performance.now();
       }
       if(!ch.rect||!ch.u)continue;
       const [x,y]=view.convertToViewportPoint(ch.rect[0],ch.rect[1]),[r,t]=view.convertToViewportPoint(ch.rect[2],ch.rect[3]);
       const point={x:(x+r)/(2*w),y:(y+t)/(2*h)};
       for(const item of items){
         if(!SH.contains(item.box,point))continue;
         const rect=[Math.min(x,r)/w,Math.min(y,t)/h,Math.max(x,r)/w,Math.max(y,t)/h];
         item.lines.push({at:item.text.length,rect});
         item.text+=ch.u+(ch.spaceAfter||ch.lineBreakAfter?" ":"");
       }
     }
     this.maps.set("source"+key,items);
   }
   return {...result,available:true};
 }
 async snapshot(sheet,pane,key,width){
   if(this.dead)return;
   const p=this.p,{SH}=bridge(p.win);
   if(!this.stage){
     this.stage=await this.frame("print.xhtml",p.doc.documentElement,"position:fixed;top:0;left:-12000px;width:820px;height:1700px;border:0");
     const d=this.stage.contentDocument;
     d.head.appendChild(elem(d,"style")).textContent=XiStudy.printCSS+"*{box-sizing:border-box}body{overflow:hidden}";
     const link=d.head.appendChild(elem(d,"link"));link.rel="stylesheet";link.href=p.math.href;
   }
   const d=this.stage.contentDocument,copy=d.importNode(sheet,true);
   copy.hidden=false;d.body.replaceChildren(copy);
   await Promise.allSettled([...copy.querySelectorAll("img")].map(im=>im.decode()));
   if(this.dead)return;
   copy.getBoundingClientRect();await d.fonts.ready;
   const area=copy.getBoundingClientRect();
   if(!area.height)throw Error("排版页为空");
   if(!this.maps.has(pane+key)){
     const items=[];
     let slice=p.win.performance.now();
     for(const block of copy.querySelectorAll(".block")){
       if(p.win.performance.now()-slice>10){
         await new Promise(done=>p.win.setTimeout(done,0));
         if(this.dead)return;
         slice=p.win.performance.now();
       }
       const r=block.getBoundingClientRect(),info=SH.textOffsets(block,".katex-mathml",true);
       const id=block.dataset.block,lines=[];
       const text=info.sentenceText;
       // Store sentence geometry only. The staging DOM is replaced on the next request.
       const cuts=SH.pairs(text,text);
       for(const part of cuts){
         const range=SH.textRange(info.nodes,part.start,part.end);
         for(const rect of SH.relativeRects(range,area))lines.push({at:part.start,rect});
       }
       items.push({id,box:[r.left/area.width,r.top/area.height,r.right/area.width,r.bottom/area.height],text,lines,
         image:sheet.querySelector('[data-block="'+id+'"] img')});
     }
     this.maps.set(pane+key,items);
   }
   const snap=await this.stage.browsingContext.currentWindowGlobal.drawSnapshot(new p.win.DOMRect(0,0,800,area.height),Math.min(3.84,width/800),"white");
   const cv=elem(p.doc,"canvas");cv.width=snap.width;cv.height=snap.height;
   cv.getContext("2d").drawImage(snap,0,0);snap.close();
   const blob=await new Promise(done=>cv.toBlob(done,"image/png"));
   if(this.dead||!blob)return;
   const dataURL=await new Promise((resolve,reject)=>{
     const file=new p.win.FileReader();
     file.onload=()=>resolve(file.result);file.onerror=()=>reject(file.error);
     file.readAsDataURL(blob);
   });
   if(!this.dead)return {available:true,width:cv.width,height:cv.height,dataURL};
 }
};

var XiMedia=class {
 constructor(study,first){
   const p=study.p,a=p.add,btn=study.btn,back=p.root.activeElement;
   const root=a(p.main,"div","lightbox");
   root.tabIndex=-1;root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");root.setAttribute("aria-label","查看插图");
   const images=[...(first.closest(".volume,.sheets,article")||p.paper).querySelectorAll("img[src]")];
   if(!images.includes(first))images.push(first);
   let index=images.indexOf(first),zoom=1,x=0,y=0,drag=null;
   const stage=a(root,"div","imageStage"),img=a(stage,"img"),control=a(root,"div","imageTools");
   img.draggable=false;
   const apply=()=>{
     img.style.transform="translate("+x+"px,"+y+"px) scale("+zoom+")";
     fit.textContent=Math.round(zoom*100)+"%";fit.title="适应窗口";
   };
   const scale=(k,ox=0,oy=0)=>{
     const next=Math.min(10,Math.max(.3,zoom*k));
     x=ox+(x-ox)*next/zoom;y=oy+(y-oy)*next/zoom;zoom=next;apply();
   };
   const reset=()=>{x=y=0;zoom=1;apply();};
   const show=step=>{
     index=(index+step+images.length)%images.length;
     img.src=images[index].src;img.alt=images[index].alt;
     count.textContent=(index+1)+" / "+images.length;reset();
   };
   const close=study.closePreview=()=>{stopPan();root.remove();study.closePreview=null;back?.focus({preventScroll:true});};
   btn(control,"‹","上一图",()=>show(-1));
   const count=a(control,"span");
   btn(control,"›","下一图",()=>show(1));
   btn(control,"−","缩小",()=>scale(.8));
   const fit=btn(control,"100%","适应窗口",reset);
   btn(control,"+","放大",()=>scale(1.25));
   for(const save of [false,true])btn(control,save?"保存":"复制",save?"另存为 PNG":"复制原图",async()=>{
     try{
       await img.decode();
       const canvas=elem(p.doc,"canvas");canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
       canvas.getContext("2d").drawImage(img,0,0);
       const {c}=bridge(p.win),payload={name:"图-"+(index+1)+".png",dataURL:canvas.toDataURL()};
       if(save)await c.saveImageData(p.rt,payload);else{c.copyImageData(p.rt,payload);count.textContent="已复制";}
     }catch(e){count.textContent="操作失败";count.title=e.message;}
   });
   btn(control,"×","关闭图片",close);
   stage.onwheel=e=>{e.preventDefault();const rect=stage.getBoundingClientRect();scale(e.deltaY>0?.86:1/.86,e.clientX-rect.left-rect.width/2,e.clientY-rect.top-rect.height/2);};
   const stopPan=XiPan(p,stage,(dx,dy)=>{x-=dx;y-=dy;apply();});
   let moved=false;
   stage.onpointerdown=e=>{if(e.button)return;moved=false;stage.setPointerCapture(e.pointerId);drag=[e.clientX-x,e.clientY-y];};
   stage.onpointermove=e=>{if(drag){if(!moved&&Math.hypot(e.clientX-drag[0]-x,e.clientY-drag[1]-y)<4)return;moved=true;x=e.clientX-drag[0];y=e.clientY-drag[1];apply();}};
   stage.onlostpointercapture=stage.onpointerup=()=>drag=null;
   stage.onclick=e=>{if(!moved&&!e.button)close();moved=false;};
   root.onkeydown=e=>{
     if(e.key==="Escape")close();else if(e.key==="ArrowLeft")show(-1);else if(e.key==="ArrowRight")show(1);
     else if(e.key==="Tab"){
       const buttons=[...root.querySelectorAll("button")];
       buttons[(buttons.indexOf(p.root.activeElement)+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus();
     }else return;
     e.preventDefault();e.stopPropagation();
   };
   show(0);root.focus();
 }
};


// Hold the middle button. Distance from the initial point controls speed.
function XiPan(p,el,move){
  const w=p.win;
  let origin,frame,last,dx,dy,rx,ry;
  const velocity=d=>Math.sign(d)*Math.min(1800,Math.max(0,Math.abs(d)-5)*8);
  function tick(now){
    if(!origin)return;
    const dt=Math.min(40,now-last)/1000;last=now;
    rx+=velocity(dx)*dt;ry+=velocity(dy)*dt;
    const x=Math.trunc(rx),y=Math.trunc(ry);rx-=x;ry-=y;
    if(x||y)move(x,y);
    frame=w.requestAnimationFrame(tick);
  }
  function stop(e){
    if(!origin||e?.pointerId!=null&&e.pointerId!==origin.pointerId)return;
    const {pointerId}=origin;origin=null;
    w.cancelAnimationFrame(frame);el.classList.remove("panning");
    if(el.hasPointerCapture(pointerId))el.releasePointerCapture(pointerId);
  }
  function start(e){
    if(e.button!==1||origin)return;
    e.preventDefault();el.setPointerCapture(e.pointerId);
    origin=e;dx=dy=rx=ry=0;last=w.performance.now();
    el.classList.add("panning");frame=w.requestAnimationFrame(tick);
  }
  function track(e){
    if(!origin||e.pointerId!==origin.pointerId)return;
    if(!(e.buttons&4)){stop(e);return;}
    dx=e.clientX-origin.clientX;dy=e.clientY-origin.clientY;
  }
  const events={pointerdown:start,pointermove:track,pointerup:stop,pointercancel:stop,lostpointercapture:stop,
    mousedown:e=>{if(e.button===1)e.preventDefault();}};
  for(const [name,fn] of Object.entries(events))el.addEventListener(name,fn);
  w.addEventListener("blur",stop);
  return ()=>{
    stop();w.removeEventListener("blur",stop);
    for(const [name,fn] of Object.entries(events))el.removeEventListener(name,fn);
  };
}
