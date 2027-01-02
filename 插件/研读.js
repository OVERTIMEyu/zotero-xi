var XiStudy=class {
 constructor(p,btn){
   this.p=p;this.btn=btn;this.images=new Map();
   this.menu=btn(p.bar,"研读","阅读模式、导出和设置",()=>this.open("研读"),"studyBtn");
   p.bar.insertBefore(this.menu,p.reload);
   this.menu.setAttribute("aria-haspopup","dialog");
   this.menu.replaceChildren();XiUI.icon(this.menu,"book");p.add(this.menu,"span","menuLabel","研读");XiUI.icon(this.menu,"down",12,"append");
   p.scroll.addEventListener("click",e=>{
     const image=e.target.closest?.("img[src]");
     if(!image||!p.source||e.button||image.closest(".greeting")||p.busy)return;
     e.preventDefault();e.stopImmediatePropagation();this.preview(image);
   },true);
   this.magnify=Math.min(3,Math.max(1,(Number(Zotero.Prefs.get("yidu.pageZoom"))||100)/100));
   this.modes(p.shortcuts,true);
   this.escape=e=>{
     if(e.defaultPrevented||this.closePreview||p.hidden||!p.host.getClientRects().length)return;
     if(this.focus){this.key(e);return;}
     if(e.key==="Escape"&&p.tools.kind&&!e.composedPath().includes(p.tools.drawer))p.tools.close();
   };
   p.win.addEventListener("keydown",this.escape,true);
   this.onResize=new p.win.ResizeObserver(()=>this.scale());
   this.onResize.observe(p.scroll);
   this.stopPan=XiPan(p,p.scroll,(x,y)=>{p.scroll.scrollBy(x,y);});
 }
 key(e){
   if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||this.closePreview||e.defaultPrevented)return;
   if(e.composedPath?.()[0]?.matches?.("input,textarea,select,[contenteditable=true]"))return;
   if(this.scene?.reader){
     if(this.scene.reader.handleKeydown(e))e.stopPropagation();
     return;
   }
   const steps={ArrowRight:1,PageDown:1,ArrowLeft:-1,PageUp:-1,Home:-Infinity,End:Infinity," ":1};
   if(e.key==="Escape")this.exit();
   else if(Object.hasOwn(steps,e.key)&&this.turn)this.turn(steps[e.key]);
   else return;
   e.preventDefault();e.stopPropagation();
 }
 modes(group,quick){
   const p=this.p;
   for(const [name,key] of [["流式","flow"],["排版","layout"],["专注","focus"]]){
     const button=this.btn(group,"",name+"阅读",async()=>{
       if(p.busy||this.printing||this.entering||!p.source)return;
       p.tools.close();
       if(key==="focus")return this.toggleFocus();
       if(key==="flow")this.leaveLayout();else await this.layout();
     });
     button.dataset.mode=key;XiUI.icon(button,key);p.add(button,"span","",name);
     if(quick&&key==="focus")p.quickFocus=button;
   }
   this.updateModes(group);
 }
 updateModes(group=this.p.shortcuts){
   const p=this.p;
   for(const button of group.children){
     button.disabled=!p.source||!!p.busy||!!this.printing||!!this.entering;
     button.setAttribute("aria-pressed",String(button.dataset.mode===(this.focus?"focus":this.sheets?"layout":"flow")));
   }
 }
 measureFigures(c){
   const p=this.p;
   // Use the same width resolver as the workbench. Normalized MinerU boxes
   // supply page geometry even when this paper has no saved layout model.
   const model={pages:[{width:1000,blocks:p.blocks.filter(b=>b.kind==="fig"&&b.asset)
     .map(b=>({imagePath:b.asset,bbox:b.box.map(x=>x*1000)}))}]};
   const temp={imageMap:p.parsed.imageMap};
   try{c.pipeline.attachImageWidths(temp,model);}catch(e){Zotero.debug(String(e));}
   this.widths={...temp.imageWidths,...p.parsed.imageWidths};
   this.figures=new XiFigures.View(p,bridge(p.win).U);
 }
 prepareFigures(c){
   const {p,figures}=this;
   this.figuresReady=figures?.prepare(c).then(()=>{
     if(p.dead||this.figures!==figures||p.renderingLive||!figures.groups.some(g=>g.crop||g.verified))return;
     const sync=p.sync,saved=sync.capture();
     if(!figures.apply(sync.rows))return;
     sync.points=[];sync.turns=[];sync.wheelStart=null;
     if(saved)sync.restore(saved);
     sync.schedule();
   }).catch(e=>Zotero.debug("息 · 保留分图 "+String(e)));
 }
 figureWidth(path){
   const key=String(path).replace(/\\/g,"/").replace(/^([.][/])+/,"").split(/[?#]/,1)[0].toLowerCase();
   const percent=Math.min(100,Math.max(0,Number(this.widths?.[key]||this.widths?.[key.split("/").pop()])||0));
   return percent<=25?percent:Math.max(25,percent*.8);
 }
 // XiPages orders the sheets by PDF page number. Use a lower bound in a
 // continuous column, reading live geometry so zoom and resize need no cache.
 pageAt(top,pdf=false){
   const pages=this.sheets.children,viewer=this.p.sync.viewer;
   const measure=sheet=>{
     const div=viewer.getPageView(+sheet.dataset.page)?.div;
     if(!div)return null;
     const rect=(pdf?div:sheet).getBoundingClientRect();
     return rect.height?{rect,target:pdf?sheet:div}:null;
   };
   if(!pages.length)return null;
   if(!pdf||(viewer.scrollMode===0&&viewer.spreadMode===0)){
     let lo=0,hi=pages.length-1;
     while(lo<hi){
       const mid=(lo+hi)>>>1,hit=measure(pages[mid]);
       if(!hit)break;
       if(hit.rect.bottom>top)hi=mid;else lo=mid+1;
     }
     if(lo===hi){
       const hit=measure(pages[lo]);
       if(hit)return hit;
     }
   }
   // Spreads, reflowing pages and partially loaded PDF views need a linear scan.
   let last=null;
   for(const sheet of pages){
     const hit=measure(sheet);
     if(!hit)continue;
     last=hit;
     if(hit.rect.bottom>top)break;
   }
   return last;
 }
 layoutFollow(side,force=false){
   const p=this.p,s=p.sync,container=s.container,tr=p.scroll;
   if(!this.sheets||!this.oldSync||this.printing||p.hidden||!container||!s.viewer)return;
   const pdf=side==="pdf",from=pdf?container:tr,to=pdf?tr:container;
   if(!force&&Math.abs(s.echo[side]-from.scrollTop)<1.5)return;
   delete s.echo[side];
   const top=from.getBoundingClientRect().top+(pdf?0:p.readInset||0);
   const pair=this.pageAt(top+1,pdf);
   if(!pair)return;
   const dest=pair.target.getBoundingClientRect();
   const progress=Math.max(0,Math.min(1,(top-pair.rect.top)/pair.rect.height));
   if(dest.height)s.write(pdf?"tr":"pdf",to,to.scrollTop+dest.top-to.getBoundingClientRect().top-(pdf?p.readInset||0:0)+progress*dest.height);
 }
 preview(image){this.closePreview?.();new XiMedia(this,image);}
 clearImages(){
   for(const link of this.images.values())if(link)this.p.win.URL.revokeObjectURL(link);
   this.images=new Map();
 }
 themeImages(){
   this.clearImages();
   for(const img of this.p.root.querySelectorAll("article img,.sheets img")){
     img.style.removeProperty("--themed-image");this.themeImage(img);
   }
 }
 themeImage(img){
   const p=this.p,style=p.host.style,ink=style.getPropertyValue("--ink"),paper=style.getPropertyValue("--paper");
   if(!img.complete||!img.naturalWidth||!/^#[a-f\d]{6}$/i.test(ink)||!paper||paper.toLowerCase()==="#ffffff"||img.closest(".greeting"))return;
   const cache=this.images,key=img.src;
   if(cache.has(key)){
     if(cache.get(key))img.style.setProperty("--themed-image","url("+cache.get(key)+")");
     return;
   }
   cache.set(key,null);
   const draw=()=>{
     if(cache!==this.images||!img.isConnected||key!==img.src){cache.delete(key);return;}
     try{
       const canvas=elem(p.doc,"canvas"),scale=Math.min(1,2200/Math.max(img.naturalWidth,img.naturalHeight));
       canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
       const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0,canvas.width,canvas.height);
       applyThemePixels(ctx,canvas.width,canvas.height,{foreground:ink.slice(1).match(/../g).map(x=>parseInt(x,16)/255)});
       canvas.toBlob(blob=>{
         if(cache!==this.images||!blob)return;
         const link=p.win.URL.createObjectURL(blob);cache.set(key,link);
         for(const el of p.root.querySelectorAll("article img,.sheets img"))
           if(el.src===key)el.style.setProperty("--themed-image","url("+link+")");
       });
     }catch(e){Zotero.debug("息 · 保留原图 "+e);}
   };
   p.win.requestIdleCallback(draw,{timeout:1500});
 }
 // Restore omissions only after text matching. Never use ordinal guesses or write into Lit.
 restoreFigures(rows){
   const p=this.p,{U}=bridge(p.win),shown=new Set([...p.paper.querySelectorAll("img")].map(im=>im.getAttribute("src")));
   const assets=new Map(),duplicate=new Set();
   for(const rec of p.parsed.imageMap||[]){
     if(rec.warning||!/^images\/[a-z0-9_.-]+\.(?:jpg|png|jpeg|webp|gif)$/i.test(rec.cleanTarget))continue;
     const file=rec.originalTarget?.split("/").pop();
     if(assets.has(file))duplicate.add(file);
     if(file)assets.set(file,rec);
   }
   for(const b of p.blocks){
     if(b.kind!=="fig"||!b.asset)continue;
     const file=b.asset.split("/").pop(),rec=assets.get(file);
     if(!rec||duplicate.has(file)||!p.source.includes(rec.cleanTarget))continue;
     const url=U.resourceURL(p.ctx.documentID,rec.cleanTarget);
     if(shown.has(url))continue;
     const next=rows.findIndex(row=>row.b.idx>=b.idx);
     const figure=elem(p.doc,"figure");figure.dataset.xiRestored="true";
     const image=p.add(figure,"img");image.src=url;image.alt=rec.id;const width=this.figureWidth(rec.cleanTarget);if(width)image.style.width=width+"%";image.tabIndex=0;
     image.setAttribute("role","button");image.title="译文缺图，已从本篇解析结果补回 · 单击放大";
     image.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();image.click();}};
     image.onload=()=>{this.themeImage(image);p.sync.schedule();};
     if(b.caption)p.add(figure,"figcaption","",b.caption);
     let anchor=rows[next]?.el;
     while(anchor&&anchor.parentElement!==p.paper)anchor=anchor.parentElement;
     p.paper.insertBefore(figure,anchor||null);
     const item={b,el:figure,text:"",kind:"fig",quality:"原图"};
     rows.splice(next<0?rows.length:next,0,item);shown.add(url);
   }
   rows.forEach((row,i)=>row.i=i);
 }
 typography(){
   const p=this.p;
   let refs=false;
   let front=!!p.paper.querySelector("h1");
   for(const node of p.paper.children){
     const text=node.textContent.trim();
     if(/^h[1-6]$/.test(node.localName))refs=/^(?:\d+\.?\s*)?(references|bibliography|参考文献|参考资料|引用文献|文献)$/i.test(text);
     if(/^h[2-6]$/.test(node.localName)||/^(?:摘要|abstract|1[.\s、]|引言|绪论)/i.test(text)||text.length>165)front=false;
     if(node.localName!=="p")continue;
     const caption=/^(?:(?:图|表|図)\s*[A-Z]?\d+[\s.．:：、]|(?:fig(?:ure)?|table|scheme)\.?\s*[A-Z]?\d+[\s.:])/i.test(text);
     if(caption&&(/^(?:图|表|図)\s*[A-Z]?\d+\s*(?:[.．:：、]|\s)/.test(text)||/^(fig(?:ure)?|table|scheme)\.?\s*[A-Z]?\d+\s*[.:]/i.test(text)))node.classList.add("xi-caption");
     if(front||refs||!text||node.matches(".xi-caption,.caption-like,:has(img),:has(.katex-display),:has(+ h1)")||
        /^(?:\[?\d+\][ .]?|[（(]\d+[)）]|doi\b|https?:|keywords?|key words|关键词|通讯作者|©|abstract\b|摘要|[a-z0-9._-]+@)/i.test(text))continue;
     if(text.length>=12||/[。！？.!?]$/.test(text))node.classList.add("xi-prose");
   }
   for(const img of p.paper.querySelectorAll("img[src]")){
     img.title="单击放大 · 滚轮缩放";img.tabIndex=0;img.setAttribute("role","button");
     img.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();img.click();}};
     const size=()=>{this.themeImage(img);if(img.naturalWidth)img.style.aspectRatio=img.naturalWidth+" / "+img.naturalHeight;};
     if(img.complete)size();else img.addEventListener("load",size,{once:true});
   }
 }
 hide(){this.menu.setAttribute("aria-expanded","false");this.p.provider.setAttribute("aria-expanded","false");}
 // Turn the existing sheets in place. A moving paper edge reveals the new
 // page without cloning its figures or fading two layers of text together.
 turnPaper(volume,old,page,dir,delay,fast){
   const back=dir<0,edge=back?"right":"left";
   const timing={duration:fast?220:410,delay:fast?0:delay,fill:"both",easing:"cubic-bezier(.32,.02,.19,1)"};
   old.classList.add("leaving");old.hidden=false;old.inert=true;
   const light=elem(volume.ownerDocument,"div","pageLight");
   if(back)light.classList.add("reverse");
   volume.append(light);
   const animations=[];
   const run=(el,frames)=>animations.push(el.animate(frames,timing));
   function finish(){
     for(const anim of animations){anim.onfinish=null;anim.cancel();}
     old.hidden=true;old.inert=false;old.classList.remove("leaving");light.remove();
     volume.stopTurn=null;
   }
   volume.stopTurn=finish;
   try{
     const trim=back?"inset(0 0 0 100%)":"inset(0 100% 0 0)";
     run(old,[{clipPath:"inset(0 0 0 0)"},{clipPath:trim}]);
     run(page,[{transformOrigin:edge+" center",transform:"perspective(2200px) rotateY("+dir*2.4+"deg) translateX("+dir*9+"px)"},
       {transformOrigin:edge+" center",transform:"perspective(2200px) rotateY(0deg) translateX(0px)"}]);
     const from=back?0:100,to=100-from;
     run(light,[{transform:"translateX("+from+"%)",opacity:0},
       {opacity:1,offset:.18},{opacity:.86,offset:.7},
       {transform:"translateX("+to+"%)",opacity:0}]);
     animations.at(-1).onfinish=finish;
   }catch(e){finish();Zotero.debug(String(e));}
 }
 exit(){
   const p=this.p;
   this.closePreview?.();this.scene?.close();
   if(this.focus){
     for(const volume of this.book.querySelectorAll(".volume"))volume.stopTurn?.();
     this.bookResize?.disconnect();this.turn=null;this.focus=false;this.book.remove();this.book=null;Object.assign(p.host.style,this.previous);
     p.main.classList.remove("booking");p.edges.update();p.resize();p.sync.enabled=this.priorSync;p.sync.label();
     const row=p.sync.rows.find(r=>r.b.page===this.bookPage);
     if(row){p.sync.update();p.scroll.scrollTop=row.btop-(p.readInset||0);p.sync.driver="tr";}
     p.sync.schedule();
   }
   this.leaveLayout();this.updateModes();
 }
 destroy(){this.stopPan?.();this.clearImages();this.onResize.disconnect();this.p.win.removeEventListener("keydown",this.escape,true);this.closePreview?.();}
 async toggleFocus(){
   const p=this.p,a=p.add;
   if(this.focus){this.exit();return;}
   if(p.busy||this.printing)throw Error("请等待当前任务完成");
   p.tools.close();if(p.webOpen)p.showWeb(false);
   p.sync.clearNative();this.leaveLayout();
   await this.figuresReady;
   if(p.dead||this.focus)return;
   const saved=p.sync.capture(),orig=p.original,prior=p.sync.enabled;
   const page=p.sync.rows.find(r=>r.b.idx===saved?.idx)?.b.page||0;
   const book=this.book=a(p.main,"div","book"),spread=a(book,"div","spread");
   const controls=a(book,"div","turnbar");
   p.sync.enabled=false;
   try{
     const make=async original=>{
       if(p.original!==original){p.original=original;p.draw(saved);}
       const sheets=a(spread,"div","volume");
       await Promise.allSettled([...p.paper.querySelectorAll("img")].map(img=>img.decode()));
       this.compose(sheets,p.sync.rows);
       return sheets;
     };
     const left=await make(true),right=p.translation?await make(false):null;
     if(p.original!==orig){p.original=orig;p.draw(saved);}
     if(!left.children.length)throw Error("缺少排版坐标");
     const fullscreen={position:"fixed",inset:Math.max(0,p.parent.getBoundingClientRect().top)+"px 0 0",width:"100vw",zIndex:"10000"};
     this.previous=Object.fromEntries(Object.keys(fullscreen).map(k=>[k,p.host.style[k]]));
     this.focus=true;this.priorSync=prior;
     Object.assign(p.host.style,fullscreen);
     p.main.classList.add("booking");p.edges.update();book.tabIndex=0;
     const pages=[...left.children].map(x=>Number(x.dataset.page));
     const pane=Zotero.Prefs.get("yidu.pane");
     let side=right?(["source","translated"].includes(pane)?pane:"both"):"source",index=Math.max(0,pages.indexOf(page));
     const draw=this.turn=(dir=0)=>{
       const target=Math.min(pages.length-1,Math.max(0,index+dir));
       if(dir&&target===index)return;
       const previous=pages[index],volumes=[left,right].filter(Boolean);
       const animate=dir&&Math.abs(target-index)===1&&!p.win.matchMedia("(prefers-reduced-motion: reduce)").matches;
       const fast=volumes.some(v=>v.stopTurn);
       for(const v of volumes)v.stopTurn?.();
       dir=Math.sign(dir);index=target;
       for(const old of book.querySelectorAll(".paperMark"))old.remove();
       this.bookPage=pages[index];
       left.hidden=side==="translated";if(right)right.hidden=side==="source";
       const width=(book.clientWidth-44)/(side==="both"?2:1);
       for(const volume of volumes){
         const old=volume.querySelector('[data-page="'+previous+'"]');
         let current=null;
         for(const sheet of volume.children){
           sheet.hidden=Number(sheet.dataset.page)!==this.bookPage;
           if(!sheet.hidden)current=sheet;
         }
         if(!current||volume.hidden)continue;
         volume.style.zoom=String(Math.min(width/800,(book.clientHeight-90)/current.offsetHeight));
         if(animate&&old&&old!==current){
           const delay=side==="both"&&(dir>0?volume===left:volume===right)?52:0;
           this.turnPaper(volume,old,current,dir,delay,fast);
         }
       }
       for(const b of controls.querySelectorAll("[data-pane]"))b.setAttribute("aria-pressed",String(b.dataset.pane===side));
       label.textContent=(index+1)+" / "+pages.length;prev.disabled=!index;next.disabled=index===pages.length-1;
     };
     const prev=this.btn(controls,"‹","上一页",()=>draw(-1)),label=a(controls,"span");
     const next=this.btn(controls,"›","下一页",()=>draw(1));
     if(right)for(const [v,n] of [["source","原文"],["both","对照"],["translated","译文"]])this.btn(controls,n,n,()=>{side=v;Zotero.Prefs.set("yidu.pane",v);draw();}).dataset.pane=v;
     const open3D=async()=>{
       if(this.scene||!this.focus)return;
       left.stopTurn?.();right?.stopTurn?.();
       const scene=this.scene=new XiBook(this,left,right,pages,i=>{
         const saved=Zotero.Prefs.get("yidu.pane");
         if(right&&["both","source","translated"].includes(saved))side=saved;
         index=i;draw();book.focus();
       });
       try{await scene.start();}catch(e){
         if(!scene.dead){this.bookError=String(e);Zotero.logError(e);scene.close();this.normalStatus("无法启动 3D，已切换普通模式");}
       }
     };
     this.normalStatus=text=>{const info=a(book,"div","bookTip",text);p.win.setTimeout(()=>info.remove(),4200);};
     this.btn(controls,"书页模式","进入 3D 书页",async()=>{
       await open3D();if(this.scene?.reader?.renderer)Zotero.Prefs.set("yidu.normal",false);
     });
     this.btn(controls,"退出","Esc 退出专注",()=>this.exit());
     book.oncontextmenu=e=>{e.preventDefault();draw(e.clientX<book.getBoundingClientRect().left+book.clientWidth/2?-1:1);};
     spread.onclick=e=>{
       if(e.target.localName==="img"){this.preview(e.target);return;}
       if(!right)return;
       if(Zotero.Prefs.get("yidu.sentence")===false||!p.win.getSelection().isCollapsed)return;
       const block=e.target.closest(".block");if(!block)return;
       const find=el=>el.querySelector('[data-block="'+block.dataset.block+'"]');
       const l=find(left),r=find(right);if(!l||!r)return;
       const {SH}=bridge(p.win),src=SH.textOffsets(l,".katex-mathml",true),tr=SH.textOffsets(r,".katex-mathml",true);
       for(const pair of SH.pairs(src.sentenceText,tr.sentenceText)){
         const ranges=[SH.textRange(src.nodes,pair.sourceStart,pair.sourceEnd),SH.textRange(tr.nodes,pair.start,pair.end)];
         if(![...ranges[l===block?0:1]?.getClientRects()||[]].some(x=>x.left<=e.clientX&&x.right>=e.clientX&&x.top<=e.clientY&&x.bottom>=e.clientY))continue;
         for(const old of book.querySelectorAll(".paperMark"))old.remove();
         const origin=book.getBoundingClientRect();
         for(const range of ranges)for(const rect of range?.getClientRects()||[]){
           const mark=a(book,"div","paperMark");
           Object.assign(mark.style,{left:rect.left-origin.left+"px",top:rect.top-origin.top+"px",width:rect.width+"px",height:rect.height+"px"});
           p.win.setTimeout(()=>mark.remove(),2400);
         }
         break;
       }
     };
     this.bookResize=new p.win.ResizeObserver(()=>draw());this.bookResize.observe(book);
     draw();book.focus();if(!Zotero.Prefs.get("yidu.normal"))await open3D();
   }catch(e){book.remove();this.exit();p.sync.enabled=prior;if(p.original!==orig){p.original=orig;p.draw(saved);}throw e;}
 }
 strategy(body,U){
   const p=this.p,a=p.add;
   const field=a(body,"div","field strategy"),title=a(field,"div","strategyTitle","翻译策略");
   const info=this.btn(title,"","查看两种翻译策略的区别",()=>expand(help.hidden?help:null),"strategyInfo");
   XiUI.icon(info,"info",17);
   const opener=this.btn(field,"","",()=>expand(list.hidden?list:null),"strategyPicker");
   const current=a(opener,"span");
   XiUI.icon(opener,"down",15,"append");
   const list=a(field,"div","strategyList"),help=a(field,"div","strategyHelp");
   list.id="xiStrategyList";help.id="xiStrategyHelp";
   list.setAttribute("role","group");list.setAttribute("aria-label","翻译策略");
   opener.setAttribute("aria-controls",list.id);info.setAttribute("aria-controls",help.id);
   for(const [name,detail] of [
     ["全文连续翻译","通读全文，尽量统一术语。一般论文推荐。"],
     ["分块翻译","把长文拆开翻译，适合全文超出模型输入限制时使用。跨块衔接可能稍弱。"]
   ]){
     const line=a(help,"div");a(line,"strong","",name);a(line,"span","",detail);
   }
   function expand(target){
     list.hidden=target!==list;help.hidden=target!==help;
     opener.setAttribute("aria-expanded",String(!list.hidden));
     info.setAttribute("aria-expanded",String(!help.hidden));
   }
   const options=[["full_context","全文连续翻译"],["chunked","分块翻译"]];
   const items=options.map(([value,name])=>{
     const b=this.btn(list,name,name,()=>{
       if(p.busy)return;
       U.setPref("translationMode",value);
       refresh();expand();opener.focus({preventScroll:true});
       p.note("翻译策略已保存 · 下次翻译生效");
     });
     XiUI.icon(b,"tick",15,"append");
     return b;
   });
   function refresh(){
     const value=translationStrategy(p.win);
     options.forEach(([key,name],i)=>{
       items[i].setAttribute("aria-pressed",String(key===value));
       if(key===value)current.textContent=name;
     });
     opener.setAttribute("aria-label","翻译策略，"+current.textContent);
   }
   opener.disabled=p.busy;
   refresh();expand();
   field.addEventListener("keydown",e=>{
     if(e.key==="Escape"&&(!list.hidden||!help.hidden)){
       e.stopPropagation();e.preventDefault();
       const button=list.hidden?info:opener;
       expand();button.focus();
     }else if((e.key==="ArrowDown"||e.key==="ArrowUp")&&e.target!==info){
       e.stopPropagation();e.preventDefault();
       expand(list);
       const i=items.indexOf(e.target);
       (i<0?items.find(b=>b.getAttribute("aria-pressed")==="true"):items[(i+(e.key==="ArrowDown"?1:-1)+items.length)%items.length]).focus();
     }
   });
   field.addEventListener("focusout",()=>{
     // Gecko may omit relatedTarget while focus moves inside the shadow tree.
     p.win.setTimeout(()=>{if(!field.contains(p.root.activeElement))expand();},0);
   });
   body.addEventListener("pointerdown",e=>{if(!field.contains(e.target))expand();});
 }
 async open(tab){
   const p=this.p,t=p.tools,a=p.add,{c,U}=bridge(p.win);
   if(t.kind==="study"&&this.tab===tab){t.close();return;}
   const fromMenu=t.kind==="study"&&this.tab==="研读";
   t.close();t.kind="study";this.tab=tab;
   const engineTab=tab==="AI 助手";
   const owner=engineTab&&p.provider.clientWidth&&!fromMenu?p.provider:this.menu;
   owner.setAttribute("aria-expanded","true");t.owner=owner;
   const d=t.drawer;d.hidden=false;d.className="drawer study";d.setAttribute("aria-label",tab);
   d.classList.toggle("navigation",tab==="研读");d.classList.toggle("engineMenu",engineTab);
   if(tab!=="研读"){
     const top=a(d,"div","drawerTitle");
     if(fromMenu||!engineTab)XiUI.symbol(this.btn(top,"","返回研读",()=>this.open("研读")),"prev");
     a(top,"strong","",engineTab?"翻译引擎":tab==="设置"?"翻译设置":tab);
     XiUI.symbol(this.btn(top,"","关闭",()=>t.close(),"close"),"close");
   }
   const body=t.body=a(d,tab==="研读"?"nav":"div","drawerBody");
   p.win.requestAnimationFrame(()=>{
     if(!body.isConnected)return;
     if(engineTab&&owner===p.provider){
       const pos=owner.getBoundingClientRect(),panel=p.main.getBoundingClientRect();
       const x=pos.left-panel.left;
       if(p.main.classList.contains("empty")){
         const bottom=pos.bottom-panel.top+10,top=pos.top-panel.top-d.offsetHeight-10;
         const y=bottom+d.offsetHeight+8<=panel.height?bottom:top>=8?top:(panel.height-d.offsetHeight)/2;
         d.style.setProperty("--picker-y",Math.max(6,y)+"px");
       }
       d.style.left=Math.max(6,Math.min(x,p.main.clientWidth-d.offsetWidth-6))+"px";d.style.right="auto";
     }
     if(owner.matches(":focus-visible"))body.querySelector("button:not(:disabled),input")?.focus({preventScroll:true});
   });
   const act=(txt,fn,cls="")=>this.btn(body,txt,txt,async()=>{
     try{await fn();}catch(e){if(body.isConnected)a(body,"p","notice",displayMessage(e.message||String(e)));else p.fail(e);}
   },cls);
   const hint=text=>a(body,"p","hint",text);
   const field=(label,value,multi=false)=>{
     const wrap=a(body,"label","field",label),input=a(wrap,multi?"textarea":"input");
     input.value=value||"";if(multi)input.rows=3;return input;
   };
   if(tab==="研读"){
     body.classList.add("choices");body.setAttribute("aria-label","阅读选项");
     const modes=XiUI.group(p,body,"阅读视图");
     modes.classList.add("menuModes");this.modes(modes,false);
     if(p.source)XiUI.slider(p,body,this.btn);
     const row=a(body,"div","tick","同句高亮");
     const gestures=XiUI.group(p,row,"双栏同句高亮");
     const refresh=()=>{for(const b of gestures.children)b.setAttribute("aria-pressed",String(p.sync.trigger===b.dataset.gesture));};
     for(const [value,title] of [["left","左键"],["right","右键"],["off","关闭"]]){
       const b=this.btn(gestures,title,title==="关闭"?"关闭同句高亮":"双栏阅读时用"+title+"对照原句",()=>{
         p.sync.trigger=value;refresh();
       });
       b.dataset.gesture=value;
     }
     refresh();
     const label=a(body,"label","tick","选译文时同步选中原文");
     label.title="松开鼠标后在 PDF 中选中对应原句。其他插件也能读取选区，可能触发自动翻译等操作。";
     const native=a(label,"input");native.type="checkbox";native.setAttribute("role","switch");
     native.checked=p.sync.nativeEnabled;
     native.onchange=()=>{p.sync.nativeEnabled=native.checked;};
     const material=a(body,"label","tick advancedMaterial","高级材质");
     material.title="开启后可选择液态玻璃或简单模糊，关闭后使用浅灰色卡。";
     const toggle=a(material,"input");toggle.type="checkbox";toggle.setAttribute("role","switch");
     const apply=(key,value)=>{
       Zotero.Prefs.set("yidu.testing."+key,value);
       for(const panel of panels.values())panel.edges?.update();
     };
     toggle.onchange=()=>apply("advancedMaterial",toggle.checked);
     const styles=XiUI.group(p,body,"高级材质样式");
     styles.classList.add("materialStyle");
     for(const [value,name,title] of [["glass","液态玻璃","背景模糊，控件随指针高光回弹"],["blur","简单模糊","只模糊背景，关闭指针玻璃动效"]]){
       const b=this.btn(styles,name,title,()=>apply("materialStyle",value));
       b.dataset.style=value;
     }
     p.edges.update();
     XiUI.separator(p,body);
     for(const [tabName,label,key] of [["AI 助手","翻译引擎","translate"],["连接 Codex","连接 Codex","engine"],["设置","翻译设置","sliders"],["数据管理","数据管理","storage"],["导出 PDF","导出 PDF","export"]]){
       const b=act(label,()=>this.open(tabName),"navRow");
       XiUI.icon(b,key);
       if(tabName==="AI 助手")a(b,"small","trailing",p.provider.textContent);
       XiUI.icon(b,"next",14,"append");
     }
     XiUI.separator(p,body);
     const tools=a(body,"div","miniTools");
     for(const [target,key,label] of [[p.webBtn,"web","网页"],[p.reload,"reload","刷新"],[p.help,"help","提醒"]]){
       if(target.hidden)continue;
       const b=this.btn(tools,label,target.title,()=>{t.close();target.click();});
       XiUI.icon(b,key,14);b.disabled=target.disabled;
     }
   }
   if(tab==="设置"){
     const cfg=c.getSettings();
     body.classList.add("preferences");
     const lang=field("目标语言",cfg.targetLanguage);
     if(!p.useCodex)this.strategy(body,U);
     const inst=field("术语与文风",cfg.customTranslationInstruction,true);inst.placeholder="例如将 grouser 统一译为履齿";
     XiUI.separator(p,body);
     const token=field("MinerU 令牌");token.type="password";token.autocomplete="off";token.placeholder=c.secrets.has("mineru")?"已设置，留空保留":"首次解析时需要";
     if(!p.useCodex){
       const label=a(body,"label","tick","DeepSeek 优先逐句翻译");
       label.title="优先保留上下文和原意。把被图表、分页或分栏打断的句子连起来理解，尽量逐句翻译。下次翻译生效。";
       const sw=a(label,"input");sw.type="checkbox";sw.setAttribute("role","switch");
       sw.checked=Zotero.Prefs.get("yidu.sentencePrompt")===true;sw.disabled=p.busy;
       sw.onchange=()=>{Zotero.Prefs.set("yidu.sentencePrompt",sw.checked);p.note("已保存 · 从下次翻译生效");};
     }
     XiUI.separator(p,body);
     let paths=[...(cfg.translationReferencePaths||[])];
     const list=a(body,"div");
     const show=()=>{
       list.replaceChildren();list.hidden=!paths.length;
       for(const path of paths){
         const row=a(list,"div","fileLine");a(row,"span","filePath",path);
         this.btn(row,"移除","仅从参考列表移除",()=>{paths=paths.filter(q=>q!==path);show();});
       }
     };show();
     const pick=act("参考文件",async()=>{paths=await c.selectReferenceFiles(p.win,paths);show();},"navRow");
     XiUI.icon(pick,"plus");a(pick,"small","trailing","DeepSeek");

     act("保存",async()=>{
       if(!lang.value.trim())throw Error("请填写目标语言");
       if(token.value.trim()){
         const value=token.value.trim().replace(/^Bearer\s+/i,"");
         if(Number.parseInt(Zotero.version,10)>=11){
           if(!c.secrets._fallbackSet("mineru",value))throw Error("无法加密保存令牌");
           c.secrets._cache.set("mineru",value);
         }else if(!await c.secrets.setMinerUToken(value))throw Error("令牌保存失败");
       }
       for(const [k,v] of Object.entries({targetLanguage:lang.value.trim(),translationReferencePaths:JSON.stringify(paths),customTranslationInstruction:inst.value.trim()}))U.setPref(k,v);
       t.close();await p.refresh();p.note("已保存设置");
     },"primary").disabled=p.busy;
   }
   if(tab==="AI 助手"){
     body.classList.add("engineBody");
     const group=a(body,"div","engines");group.setAttribute("role","group");group.setAttribute("aria-label","翻译引擎");
     for(const [id,title,desc] of [["codex","Codex","桌面端"],["web","DeepSeek","网页版"]]){
       const button=this.btn(group,"",title,async()=>{
         if(p.busy)return;
         if(id==="codex")await codexPath();
         Zotero.Prefs.set("yidu.engine",id);p.engineUI();
         t.close();p.note(title+" · 已选用");
       },"engine");
       XiUI.icon(button,id==="web"?"web":"engine");
       a(button,"strong","",title);a(button,"small","trailing",desc);XiUI.icon(button,"tick",15,"append");
       button.setAttribute("aria-pressed",String((id==="codex")===p.useCodex));button.disabled=p.busy;
     }
     XiUI.separator(p,body);
     XiUI.icon(act("连接 Codex",()=>this.open("连接 Codex"),"navRow"),"engine");
     XiUI.icon(act("翻译设置",()=>this.open("设置"),"navRow"),"sliders");
     const local=group.querySelector(".engine");
     local.title="使用 Windows 客户端登录账号与额度";
     try{await codexPath();}catch(e){local.title=e.message;local.querySelector("small").textContent="未找到客户端";}
   }
   if(tab==="连接 Codex")await codexPage(p,body,act);
   if(tab==="数据管理"){
     body.classList.add("dataBody");
     XiUI.icon(act("本篇文件",()=>t.toggle("files"),"navRow"),"files");
     XiUI.icon(act("打开目录",()=>Zotero.File.pathToFile(c.storage.documentsRoot).launch(),"navRow"),"storage");
     if(c.scheduleStorageMigration&&c.storageLocation){
       const migrate=act("迁移插件数据",async()=>{
         if(migrate.disabled)return;
         migrate.disabled=true;
         try{
           if(c!==currentCore())throw Error("翻译核心已切换，请重新打开数据管理。");
           await c.scheduleStorageMigration(p.win);
         }finally{
           migrate.disabled=false;showLocation();
         }
       },"navRow");
       const row=a(body,"div","migrationRow");
       row.append(migrate);
       const info=this.btn(row,"","迁移说明",()=>explain(true),"migrationInfo");
       info.removeAttribute("title");
       XiUI.icon(info,"help",17);
       const tip=a(row,"div","migrationTip","迁移全部文献缓存，原始 PDF 不变。\n重启 Zotero 后生效，重启前可取消。");
       tip.hidden=true;tip.id="xiMigrationTip";tip.setAttribute("role","tooltip");
       info.setAttribute("aria-describedby",tip.id);
       const explain=visible=>{
         tip.hidden=!visible;
         if(visible){
           const room=row.getBoundingClientRect().top-body.getBoundingClientRect().top;
           tip.classList.toggle("below",room<tip.offsetHeight+10);
         }
       };
       info.onpointerenter=()=>explain(true);
       info.onpointerleave=()=>explain(false);
       info.onfocus=()=>explain(true);
       info.onblur=()=>explain(false);
       info.onkeydown=e=>{
         if(e.key==="Escape"&&!tip.hidden){e.stopPropagation();explain(false);}
       };
       body.addEventListener("scroll",()=>explain(false),{passive:true});
       const location=a(body,"div","hint storageLocation");
       a(location,"span","","当前位置");
       const current=a(location,"span","storagePath");
       const scheduled=a(body,"div","hint storagePending");
       // Native title tooltips wrap Windows drive prefixes. The top layer can span both reader panes.
       const preview=a(body,"div","storagePreview");
       preview.setAttribute("popover","manual");
       preview.setAttribute("aria-hidden","true");
       const dismiss=()=>{if(preview.matches(":popover-open"))preview.hidePopover();};
       for(const field of [current,scheduled]){
         field.tabIndex=0;
         const reveal=()=>{
           if(!field.isConnected||!field.textContent||field.scrollWidth<=field.clientWidth)return;
           preview.textContent=field.textContent;
           preview.showPopover();
           const r=field.getBoundingClientRect(),box=preview.getBoundingClientRect();
           preview.style.left=Math.max(8,Math.min(r.left,p.win.innerWidth-box.width-8))+"px";
           preview.style.top=(r.bottom+box.height+14<p.win.innerHeight?r.bottom+6:r.top-box.height-6)+"px";
           preview.scrollLeft=0;
         };
         field.onpointerenter=field.onfocus=reveal;
         field.onpointerleave=field.onblur=dismiss;
         field.onpointermove=e=>{
           if(!preview.matches(":popover-open")||preview.scrollWidth<=preview.clientWidth)return;
           const r=field.getBoundingClientRect();
           preview.scrollLeft=(preview.scrollWidth-preview.clientWidth)*(e.clientX-r.left)/r.width;
         };
         field.onkeydown=e=>{
           if(e.key==="Escape"&&preview.matches(":popover-open")){e.stopPropagation();dismiss();}
         };
       }
       body.addEventListener("scroll",dismiss,{passive:true});
       const showLocation=()=>{
         const {path,pending}=c.storageLocation();
         const label=pending?"取消迁移":"迁移插件数据";
         migrate.textContent=label;migrate.title=label;migrate.setAttribute("aria-label",label);XiUI.icon(migrate,"storage");
         current.textContent=path;
         scheduled.hidden=!pending;
         scheduled.textContent=pending||"";
       };
       showLocation();
     }else hint(standalone?"当前翻译核心暂不支持迁移，请先更新。":"迁移插件数据需要启用 LitMTrans 2.2.0 或更高版本。");
     const msg=a(body,"div","summaryBar","统计中");XiUI.icon(msg,"spinner");
     const all=await c.getStorageSummary(p.id);
     if(!body.isConnected)return;
     msg.replaceChildren();body.prepend(msg);
     for(const [value,label] of [[all.documents.length,"文献"],[t.format(all.documentsTotalBytes),"占用"],[all.orphanedCount,"未关联"]]){
       const item=a(msg,"div");a(item,"strong","",String(value));a(item,"small","",label);
     }
     const actions=a(body,"div","cacheActions");
     for(const wipe of [false,true]){
       const button=act(wipe?"清空所有数据":"一键清理非必要文件",()=>XiCleanup.ask(p,c,all.documents,wipe),wipe?"danger":"");
       actions.append(button);button.disabled=!all.documents.length||p.busy;
     }
     const search=field("搜索文献",""),list=a(body,"div","cacheList");
     const draw=()=>{
       list.replaceChildren();
       for(const doc of all.documents.filter(x=>String(x.title+" "+x.id).toLowerCase().includes(search.value.toLowerCase()))){
         const row=a(list,"details","usage");
         const summary=a(row,"summary");
         a(summary,"span","",doc.title||doc.id);a(summary,"small","",doc.totalBytesFormatted);
         a(row,"div","filePath",standalone?PathUtils.filename(doc.path):doc.path);
         this.btn(row,"打开目录","打开缓存目录",()=>Zotero.File.pathToFile(doc.path).launch());
         for(const cat of Object.values(doc.categories||{}))if(cat.bytes){
           const line=a(row,"div","fileLine");a(line,"span","",displayMessage(cat.label)+" · "+t.format(cat.bytes));
           if(["chat","deepseekWeb","logs","mineruResult"].includes(cat.key))this.btn(line,"清理","清理该类共享数据",async()=>{
             if(p.busy||this.printing||!t.confirm("确定清理「"+doc.title+"」的"+cat.label+"？使用同一份数据的插件也会受影响。"))return;
             await XiCleanup.guard(c,doc);await c.storage.clearDocumentSubcategory(doc.id,cat.key);t.close();await this.open(tab);
           });
         }
       }
     };search.oninput=draw;draw();
   }
   if(tab==="导出 PDF"){

     if(!p.translation||p.busy){hint("请先完成翻译。");return;}
     for(const layout of [false,true])XiUI.icon(act(layout?"排版 PDF":"流式 PDF",async()=>{
       t.close();await this.exportPDF(layout);
     },"navRow"),layout?"layout":"flow");
     hint("导出后添加到当前文献");
   }
 }

 leaveLayout(){
   if(!this.sheets)return;
   const p=this.p,n=this.currentPage();p.sync.clear();p.sync.clearNative();
   this.sheets.remove();this.sheets=null;p.paper.hidden=false;this.updateModes();
   p.sync.enabled=this.oldSync;p.sync.label();p.sync.button.disabled=!p.sync.rows.length;
   p.sync.update();
   const row=p.sync.rows.find(r=>r.b.page===n);
   if(row)p.scroll.scrollTop=row.btop-(p.readInset||0);
   p.sync.schedule();
 }
 currentPage(){
   const r=this.p.scroll.getBoundingClientRect();
   return Number([...this.sheets.children].find(x=>x.getBoundingClientRect().bottom>r.top+(this.p.readInset||0)+12)?.dataset.page||0);
 }
 scale(){
   if(!this.sheets)return;
   const zoom=String(Math.max(.15,(this.p.scroll.clientWidth-18)/800*(this.magnify||1)));
   if(this.sheets.style.zoom===zoom)return;
   this.sheets.style.zoom=zoom;
   this.layoutFollow("pdf",true);
 }
 // Measure the unscaled KaTeX bases once per available width, then write
 // all sizes together. Never use transformed screen pixels for a page column.
 static fitMath(root){
   const groups=[];
   for(const line of root.querySelectorAll(".katex-display > .katex > .katex-html")){
     let body=line.querySelector(":scope > .xiFormula");
     const tag=line.querySelector(":scope > .tag");
     if(!body){
       body=elem(line.ownerDocument,"span","xiFormula");
       for(const child of [...line.childNodes])if(child!==tag)body.append(child);
       line.prepend(body);
     }
     body.querySelector(":scope > br.xiBreak")?.remove();
     line.classList.remove("xiStack","xiWrap");
     body.style.removeProperty("font-size");
     groups.push({line,body,tag});
   }
   for(const g of groups){
     const {line,body,tag}=g,w=line.clientWidth-5;
     if(w<=0)continue;
     const natural=body.offsetWidth;
     g.stack=tag&&natural+2*(tag.offsetWidth+10)>w;
     let need=natural;
     if(natural>w*1.34&&body.children.length>1){
       // Break only where KaTeX already split the expression, never inside
       // fractions, radicals or the limits of an operator.
       g.wrap=true;
       const parts=Array.from(body.children);
       need=0;
       let width=0,best=Infinity;
       for(const part of parts){
         width+=part.offsetWidth;
         need=Math.max(need,part.offsetWidth);
         // Prefer two intact sides of an equation over a break inside a term.
         const longest=Math.max(width,natural-width);
         if(longest<=w&&longest<best&&part.textContent.trimEnd().endsWith("=")){
           best=longest;g.split=part;
         }
       }
     }
     g.scale=Math.min(1,w/need);
   }
   for(const {line,body,stack,wrap,scale,split} of groups){
     if(stack)line.classList.add("xiStack");
     if(wrap)line.classList.add("xiWrap");
     if(split)split.after(elem(line.ownerDocument,"br","xiBreak"));
     if(scale<1)body.style.fontSize=(scale*.985)+"em";
   }
 }
 compose(root,rows){
   return XiPages.compose(this.p,root,rows);
 }
 async layout(){
   const p=this.p;if(this.sheets||this.entering)return;if(!p.sync.rows.length)throw Error("没有可用的页面定位数据");
   this.entering=true;this.updateModes();
   try{await this.figuresReady;await Promise.allSettled([...p.paper.querySelectorAll("img")].map(im=>im.decode()));}finally{this.entering=false;this.updateModes();}
   if(p.dead||this.sheets||this.focus)return;
   const at=p.sync.capture()?.idx,n=p.sync.rows.find(row=>row.b.idx===at)?.b.page||0;
   p.sync.stopMotion();p.sync.clear();p.sync.clearNative();this.oldSync=p.sync.enabled;p.sync.enabled=false;p.sync.label();p.sync.button.disabled=false;p.sync.button.setAttribute("aria-checked",String(this.oldSync));p.sync.button.textContent="按页同步";
   p.sync.echo={};p.sync.pending=null;
   this.sheets=p.add(p.scroll,"div","sheets");
   this.links=this.compose(this.sheets,p.sync.rows);p.paper.hidden=true;this.scale();this.updateModes();
   const page=this.sheets.querySelector('[data-page="'+n+'"]');
   if(this.oldSync)this.layoutFollow("pdf",true);
   else if(page)p.scroll.scrollTop+=page.getBoundingClientRect().top-p.scroll.getBoundingClientRect().top-(p.readInset||0);
   p.note("排版阅读");
 }
 async exportPDF(layout){
   const p=this.p,{c}=bridge(p.win);
   if(this.printing||!p.translation||p.busy)throw Error("请等待翻译或导出完成。");
   const original=p.original,display=!!this.sheets,saved=p.sync.capture(),pos=p.scroll.scrollTop;
   const path=PathUtils.join(PathUtils.tempDir,"xi-"+Zotero.Utilities.generateObjectKey()+".pdf");
   const frame=p.doc.createXULElement("browser");frame.setAttribute("type","content");frame.setAttribute("maychangeremoteness","true");this.printing=true;this.updateModes();
   try{
     p.note("正在生成译文 PDF…");p.quickFocus.disabled=p.reload.disabled=p.go.disabled=p.mode.disabled=this.menu.disabled=true;
     if(display)this.leaveLayout();
     if(original)p.switchMode();
     await this.figuresReady;
     p.mode.disabled=true;
     await Promise.all([...p.paper.querySelectorAll("img")].map(im=>im.decode()));
     frame.style.cssText="position:fixed;left:-10000px;top:0;width:800px;height:1132px;border:none";
     p.doc.documentElement.append(frame);frame.setAttribute("src","chrome://xiglassreader/content/print.xhtml");
     for(let k=0;k<100&&(!frame.contentDocument?.documentURI?.startsWith("chrome://xiglassreader/")||!frame.contentDocument.body);k++)await new Promise(resolve=>p.win.setTimeout(resolve,50));
     const d=frame.contentDocument||frame.contentWindow?.document;if(!d?.body||!d.documentURI.startsWith("chrome://xiglassreader/"))throw Error("未能初始化打印页");
     const a=(parent,n)=>parent.appendChild(d.createElementNS("http://www.w3.org/1999/xhtml",n));
     const style=a(d.head,"style");
     style.textContent=XiStudy.printCSS+(layout?"@page{size:800px 1132px;margin:0}":"@page{size:A4;margin:18mm 17mm}");
     const math=a(d.head,"link");math.rel="stylesheet";math.href=p.math.href;
     const root=a(d.body,layout?"div":"article");
     if(layout){
       if(!p.sync.rows.length)throw Error("缺少排版定位数据，请导出流式 PDF。");
       const source=p.add(p.scroll,"div","sheets");source.style.cssText="position:absolute;left:-9999px;width:800px";
       try{
         this.compose(source,p.sync.rows);
         for(const page of source.children){
           const leaf=a(root,"div");leaf.className="leaf";
           const copy=page.cloneNode(true);
           copy.style.transform="scale("+Math.min(1,1131/page.offsetHeight)+")";
           leaf.append(d.importNode(copy,true));
         }
       }finally{source.remove();}
     }else for(const node of p.paper.children)root.append(d.importNode(node,true));
     await Promise.all([...root.querySelectorAll("img")].map(im=>im.decode()));
     if(!math.sheet)await new Promise(done=>{math.onload=math.onerror=done;p.win.setTimeout(done,2000);});
     if(!layout)root.style.width="min(100%,174mm)";
     root.getBoundingClientRect();
     await d.fonts.ready;
     if(!layout)XiStudy.fitMath(root);
     const name="息 · "+(layout?"排版":"流式")+"译文 · "+c.getSettings().targetLanguage+" · "+p.ctx.attachment.key;
     await c.printWorkbenchPDF({...p.rt,browser:{browsingContext:frame.browsingContext||frame.contentWindow?.browsingContext}},{path,pane:"translation",expectedPages:layout?root.children.length:0});
     const attach=await c.createGeneratedPDFAttachment(p.ctx,path,name);
     p.note("已保存附件 · "+name);
     return attach;
   }finally{
     frame.remove();this.printing=false;this.updateModes();
     p.quickFocus.disabled=p.reload.disabled=p.go.disabled=p.mode.disabled=this.menu.disabled=false;
     await IOUtils.remove(path,{ignoreAbsent:true});
     if(original&&!p.original){p.original=true;p.draw(saved);}
     if(display)await this.layout();
     p.scroll.scrollTop=pos;
   }
 }
};
XiStudy.printCSS=`
*{box-sizing:border-box}p.xi-prose{text-indent:2em;text-align:justify}p.xi-caption,figcaption{text-align:center;font-size:.88em}body{background:white;color:#16191b;margin:0;font:14px/1.7 "PingFang SC","苹方-简","Microsoft YaHei UI",sans-serif}
article{overflow-wrap:anywhere}h1,h2,h3{break-after:avoid;line-height:1.4}p{orphans:2;widows:2}
img,figure,tr{break-inside:avoid}img{display:block;max-width:100%;max-height:900px;margin:auto}
table{border-collapse:collapse;font-size:.85em;width:100%;table-layout:fixed}td,th{border:1px solid #bbb;padding:3px;overflow-wrap:anywhere}
.leaf{width:800px;height:1131px;overflow:hidden;break-after:page}.leaf:last-child{break-after:auto}
.sheet{width:800px;position:relative;transform-origin:0 0;font:14px/1.35 "PingFang SC","苹方-简","Microsoft YaHei UI",sans-serif}
.block{position:absolute;transform-origin:0 0;overflow-wrap:anywhere}
.block *{max-width:100%}.block p,.block figure,.block h1,.block h2,.block h3,.block h4,.block ul,.block ol,.block table,.block li{margin:0;padding:0}
.block img{display:block;margin:auto;width:auto;height:auto;object-fit:contain}
.folio{position:absolute;bottom:1.5%;width:100%;text-align:center;font-size:11px}

.sheet .column{position:absolute;transform-origin:0 0;left:6%;width:43.2%;font-family:"PingFang SC","苹方-简","Microsoft YaHei UI",sans-serif;line-height:1.33}
.sheet .column.right{left:50.8%}.sheet .column.wide{width:88%}
.sheet .block{position:static;display:flow-root;width:100%;margin:0 0 .38em;padding:0;overflow-wrap:anywhere;word-break:normal}
.sheet .block :is(p,li,h1,h2,h3,h4,h5,h6,pre,figure,div,table,blockquote){padding:0;margin:0;list-style:none;line-height:1.33}
.sheet .block h1{font-size:1.55em}.sheet .block h2{font-size:1.21em}.sheet .block h3,.sheet .block h4{font-size:1.09em}
.sheet .block table{font-size:.82em;table-layout:fixed;width:100%;border-collapse:collapse}
.sheet .block th,.sheet .block td{padding:2px;border:1px solid #abadb0;overflow-wrap:anywhere}
.sheet .block img{object-fit:contain;display:block;width:auto;height:auto;max-width:100%;margin:0 auto}
.sheet .block .katex{font-size:.9em}.sheet .block .katex-display{white-space:normal;overflow-wrap:anywhere}
`;

// These metrics must match in the reader, the book snapshot and the PDF print frame.
XiStudy.pageCSS=`
.sheet .block.citation{font-size:min(.85em,var(--refSize,10px));margin-bottom:.18em}
.sheet .block.citation :is(p,li,div){line-height:1.18;text-indent:0}
.sheet.compact .block{margin-bottom:.28em}
.sheet.compact .block :is(p,li){line-height:1.26}
.sheet.compact .block :is(td,th){padding:1px 2px}
.sheet .plate{margin:0 0 .6em;break-inside:avoid}
.sheet .pictureLine{display:grid;align-items:start;gap:8px;margin:0 auto;max-width:100%}
.sheet .plate .block{margin:0;min-width:0}
.sheet .plate .block :is(p,figcaption){font-size:.86em;line-height:1.32;text-indent:0;text-align:center;margin:3px 0 0;color:inherit}
.sheet .plate .block img{display:block;margin:auto;object-fit:contain;object-position:center}
.sheet .block table{display:table}
.sheet .block :is(td,th){min-width:0}
.katex-display{overflow:visible;max-width:100%;padding:.35em 0;text-indent:0;letter-spacing:normal;break-inside:avoid}
.sheet .block .katex-display{margin:.35em 0;padding:0}
.katex .op-symbol{position:relative}
.block .katex-html *{max-width:none}
:is(article,.sheet,.bookRef) .katex-display>.katex>.katex-html{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center}
:is(article,.sheet,.bookRef) .katex-display>.katex>.katex-html>.tag{position:static;grid-column:3;justify-self:end;width:max-content}
.katex-display .xiFormula{grid-column:2;display:block;width:max-content;justify-self:center;white-space:nowrap}
:is(article,.sheet,.bookRef) .katex-display>.katex>.katex-html:is(.xiStack,.xiWrap){grid-template-columns:minmax(0,1fr)}
:is(article,.sheet,.bookRef) .katex-display>.katex>.katex-html.xiStack>.tag{grid-column:1;grid-row:2;margin-top:.18em}
.katex-display :is(.xiStack,.xiWrap)>.xiFormula{grid-column:1}
.katex-display .xiWrap>.xiFormula{width:100%;white-space:normal;text-wrap:balance;line-height:1.55}
.katex-display .xiStack>.tag>.strut{display:none}
`;
XiStudy.printCSS+=XiStudy.pageCSS;
