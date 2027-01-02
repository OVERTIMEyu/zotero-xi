// Shared controls for the reader's shadow root. Icons retain intrinsic geometry without CSS.
var XiUI=(()=>{
 const paths={
   search:"M18 11a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 5 5",
   book:"M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14",
   flow:"M4 5h16M4 10h11M4 15h16M4 20h12",
   layout:"M3 4h18v16H3z M12 4v16M6 8h3 M6 12h3 M15 8h3 M15 12h3 M15 16h3",
   focus:"M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5 M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0",
   web:"M3 5h18v14H3z M3 9h18 M6 7h.1 M9 7h.1",
   sliders:"M3 6h9m4 0h5 M3 12h3m4 0h11 M3 18h11m4 0h3 M13 4v4 M7 10v4 M15 16v4",
   storage:"M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0 M4 6v12a8 3 0 0 0 16 0V6 M4 12a8 3 0 0 0 16 0",
   export:"M12 3v12m-5-5 5 5 5-5 M4 16v4h16v-4",
   engine:"M4 5h16v14H4z M7 9l3 3-3 3 M13 15h4",
   close:"M6 6l12 12M18 6 6 18", next:"M9 6l6 6-6 6",prev:"M15 6l-6 6 6 6",down:"M6 9l6 6 6-6",
   tick:"M5 12l5 5 9-10",reload:"M20 11a8 8 0 1 0-2 6 M20 4v7h-7",
   info:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 11v5 M12 7.6v.2",
   help:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7.5v5.5 M12 16.3v.2",
   outline:"M4 6h.2M4 12h.2M4 18h.2M9 6h11M9 12h11M9 18h11",
   files:"M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z M3 10h18",
   plus:"M5 12h14 M12 5v14",minus:"M5 12h14",spinner:"M21 12a9 9 0 1 1-9-9",
   key:"M14 10a5 5 0 1 0-1-4L3 16v5h5v-3h3v-3l4-4",
   gear:"M12 7v10M7 12h10 M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0"
 };
 function icon(el,name,size=16,place="prepend"){
   const doc=el.ownerDocument,ns="http://www.w3.org/2000/svg",svg=doc.createElementNS(ns,"svg"),line=doc.createElementNS(ns,"path");
   for(const [k,v] of Object.entries({width:size,height:size,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.8","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))svg.setAttribute(k,v);
   svg.classList.add("glyph",name+"Glyph");
   svg.style.cssText="display:block;flex:none;pointer-events:none;width:"+size+"px;height:"+size+"px";
   line.style.cssText="fill:none;stroke:currentColor";line.setAttribute("d",paths[name]);svg.append(line);
   el[place](svg);return svg;
 }
 function symbol(button,name){
   button.replaceChildren();button.classList.add("iconBtn");icon(button,name,17);return button;
 }
 function group(p,parent,title){
   const bar=p.add(parent,"div","segments");bar.setAttribute("role","group");bar.setAttribute("aria-label",title);return bar;
 }
 function separator(p,parent){p.add(parent,"div","separator").setAttribute("role","separator");}
 function slider(p,parent,btn){
   const wrap=p.add(parent,"div","sizeControl"),layout=!!p.study.sheets;
   const step=layout?15:1;
   const less=btn(wrap,"","减小",()=>adjust(-1));symbol(less,"minus");
   const input=p.add(wrap,"input");input.type="range";input.min=layout?100:12;input.max=layout?300:32;input.step=1;
   input.setAttribute("aria-label",layout?"页面缩放":"正文字号");
   const more=btn(wrap,"","增大",()=>adjust(1));symbol(more,"plus");
   const reset=btn(wrap,"","恢复默认",()=>set(layout?100:17),"sizeValue");
   const update=()=>{
     input.value=layout?Math.round((p.study.magnify||1)*100):parseFloat(p.paper.style.fontSize);
     reset.textContent=input.value+(layout?"%":" px");
     input.setAttribute("aria-valuetext",reset.textContent);
     less.disabled=+input.value<=+input.min;more.disabled=+input.value>=+input.max;
   };
   const set=v=>{
     if(layout){p.study.magnify=Math.min(300,Math.max(100,v))/100;Zotero.Prefs.set("yidu.pageZoom",Math.round(p.study.magnify*100));p.study.scale();}
     else p.font(v-parseFloat(p.paper.style.fontSize));
     update();
   };
   const adjust=dir=>set(+input.value+step*dir);
   input.oninput=()=>set(+input.value);update();
 }
 function advanced(){
   const value=Zotero.Prefs.get("yidu.testing.advancedMaterial");
   // Migrate the previous inverse switch without changing the design branch.
   if(typeof value==="boolean")return value;
   if(Zotero.Prefs.get("yidu.testing.powerSave")!==false)return false;
   const old=Zotero.Prefs.get("yidu.material");
   return old!=="solid"&&(old!=="auto"||Zotero.getMainWindow().matchMedia("(prefers-reduced-transparency:no-preference)").matches);
 }
 function materialStyle(){
   return Zotero.Prefs.get("yidu.testing.materialStyle")==="blur"?"blur":"glass";
 }
 function edges(p){
   p.views.classList.add("viewSwitch");
   Object.defineProperty(p,"readInset",{get:()=>p.webOpen?0:p.bar.offsetHeight+10});
   const observer=new p.win.ResizeObserver(entries=>{
     for(const {target} of entries){
       const top=target===p.bar,h=target.offsetHeight;
       if(h)p.main.style.setProperty(top?"--safe-top":"--safe-bottom",(h+(top?10:11))+"px");
     }
   });
   observer.observe(p.bar);observer.observe(p.bottom);
   const contrast=p.win.matchMedia("(prefers-contrast:more),(forced-colors:active)");
   const opaque=p.win.matchMedia("(prefers-reduced-transparency:reduce)");
   let effect,lens,book;
   function update(){
     const on=advanced(),style=materialStyle();
     // The in-app switch is an explicit override. Windows can disable transparency
     // even without high contrast (including while on battery).
     const explicit=Zotero.Prefs.get("yidu.testing.advancedMaterial")===true;
     const mode=on&&!contrast.matches&&(explicit||!opaque.matches)?style:"card";
     p.main.dataset.material=mode;
     if(mode!=="card"&&!effect)effect=frost(p);
     if(mode==="glass"&&effect&&!lens){
       lens=pointerLens(p);
       if(book)lens.book(book);
     }
     if(mode!=="glass"&&lens){lens.disconnect();lens=null;}
     if(mode==="card"&&effect){effect.disconnect();effect=null;}
     p.tools.tocMaterial?.();
     const toggle=p.tools.drawer.querySelector(".advancedMaterial input");
     if(toggle)toggle.checked=on;
     const group=p.tools.drawer.querySelector(".materialStyle");
     if(group){
       group.hidden=!on;
       for(const b of group.children){
         b.setAttribute("aria-pressed",String(style===b.dataset.style));
         b.disabled=mode==="card";
       }
       group.title=mode==="card"?"系统已开启高对比度或减少透明度，暂时使用色卡":"";
     }
   }
   for(const mq of [contrast,opaque])mq.addEventListener("change",update);
   update();
   return {update,hide:()=>lens?.hide(),book(frame){book=frame;lens?.book(frame);},disconnect(){
     for(const mq of [contrast,opaque])mq.removeEventListener("change",update);
     observer.disconnect();lens?.disconnect();effect?.disconnect();book=null;
   }};
   // The two translucent finishes share a single Gecko source. Plain blur has no pointer listeners.
   function frost(p){
     const id="xiScroll"+Zotero.Utilities.generateObjectKey();
     const bars=[p.bar,p.bottom,p.tools.toc,p.tools.drawer];
     if(!p.win.CSS.supports("background-image","-moz-element(#"+id+")")||!p.doc.mozSetImageElement)return;
     try{p.doc.mozSetImageElement(id,p.scroll);}catch(e){Zotero.logError(e);return;}
     p.main.classList.add("liveGlass");
     for(const bar of bars)bar.style.setProperty("--xi-source","-moz-element(#"+id+")");
     const size=()=>{
       lens?.resize();
       const viewport=p.scroll.getBoundingClientRect();
       if(!viewport.width||!viewport.height)return;
       for(const bar of bars){
         const r=bar.getBoundingClientRect();
         if(!r.width||!r.height)continue;
         bar.style.setProperty("--xi-origin",(viewport.left-r.left-1)+"px "+(viewport.top-r.top-1)+"px");
       }
     };
     const observer=new p.win.ResizeObserver(size);
     for(const node of [p.scroll,...bars])observer.observe(node);
     p.tools.drawer.addEventListener("animationend",size);
     return {disconnect(){
       p.tools.drawer.removeEventListener("animationend",size);
       observer.disconnect();
       p.main.classList.remove("liveGlass");
       for(const node of bars){
         node.style.removeProperty("--xi-source");node.style.removeProperty("--xi-origin");
       }
       p.doc.mozSetImageElement(id,null);
     }};
   }
 }
 function pointerLens(p){
   const less=p.win.matchMedia("(prefers-reduced-motion:reduce)");
   // A single pointer-transparent lens covers all controls, including rebuilt menus.
   const glint=p.add(p.main,"span","xiGlint");
   glint.setAttribute("aria-hidden","true");
   const rim=p.add(glint,"span","xiRim");
   let ticket=0,over,frame,cx,cy,last,spring;
   const hide=()=>{
     if(ticket)p.win.cancelAnimationFrame(ticket);
     ticket=0;
     last=over=null;glint.classList.remove("lit");
   };
   const paint=()=>{
     ticket=0;
     if(!over?.isConnected||over.disabled||!over.clientWidth||less.matches)return hide();
     const a=p.main.getBoundingClientRect(),b=over.getBoundingClientRect();
     const offset=over.ownerDocument===p.doc?null:frame?.getBoundingClientRect();
     const x=Math.min(1,Math.max(0,(cx-b.left)/b.width)),y=Math.min(1,Math.max(0,(cy-b.top)/b.height));
     const style=glint.style;
     style.width=b.width+"px";style.height=b.height+"px";
     style.borderRadius=over.matches(".chapter")?"var(--chapter-radius)":"var(--control-radius)";
     style.transform="translate3d("+(b.left+(offset?.left||0)-a.left-p.main.clientLeft)+"px,"+(b.top+(offset?.top||0)-a.top-p.main.clientTop)+"px,0)";
     style.setProperty("--glow-x",(x*100).toFixed(1)+"%");
     style.setProperty("--glow-y",(y*55).toFixed(1)+"%");
     // Bounce the reflection in place. The hit box never travels between rows.
     if(last!==over){
       spring?.cancel();
       spring=rim.animate([
         {transform:"scale(.92,1.04)"},{transform:"scale(1.075,.94)",offset:.33},
         {transform:"scale(.982,1.022)",offset:.65},{transform:"scale(1)"}
       ],{duration:290,easing:"ease-out"});
       last=over;
     }
     glint.classList.add("lit");
   };
   function move(e){
     cx=e.clientX;cy=e.clientY;
     if(!ticket)ticket=p.win.requestAnimationFrame(paint);
   }
   function enter(e){
     if(less.matches||e.pointerType==="touch")return hide();
     if(over&&over.contains(e.target))return move(e);
     if(!p.main.classList.contains("empty")&&p.scroll.contains(e.target)){
       if(over)hide();
       return;
     }
     // Keep the lens on the control itself, never the surrounding settings row.
     const b=e.target.closest?.("button");
     if(!b||b.disabled||b.matches(":disabled,[aria-disabled=true],[role=switch],.navRow,.engine,.strategyList button,.context button"))return hide();
     if(!b.closest("header,footer,.tocDock,.drawer,.context,.startActions,.turnbar,.imageTools")&&
        !(frame&&b.ownerDocument===frame.contentDocument))return hide();
     over=b;move(e);
   }
   function scroll(e){
     // A PDF reflow behind a stationary toolbar must not cancel its pending highlight.
     if(over&&e.target.contains?.(over))hide();
   }
   function listen(root,add){
     const method=add?"addEventListener":"removeEventListener";
     root[method]("pointermove",enter,true);
     root[method]("scroll",scroll,true);
     for(const event of ["pointercancel","click","focusout"])root[method](event,hide,true);
     root[method]("pointerleave",hide);
   }
   function book(next){
     hide();
     if(frame?.contentDocument)listen(frame.contentDocument,false);
     frame=next;
     if(frame?.contentDocument)listen(frame.contentDocument,true);
   }
   listen(p.main,true);
   less.addEventListener("change",hide);
   p.win.addEventListener("blur",hide);
   return {book,hide,resize(){if(!ticket)hide();},disconnect(){
     book(null);listen(p.main,false);less.removeEventListener("change",hide);
     spring?.cancel();p.win.removeEventListener("blur",hide);
     glint.remove();
   }};
 }

 function greeting(p,card){

   const h=new Date().getHours(),part=h<5?0:h<11?1:h<14?2:h<18?3:4;
   const cn=["您好","早上好","中午好","下午好","晚上好"][part]+"，研究员！";
   const en=["Hello","Good morning","Good afternoon","Good afternoon","Good evening"][part]+", Researcher!";
   const title=p.add(card,"h2","flipTitle");title.setAttribute("aria-label",cn);
   for(const [i,ch] of [...cn].entries()){
     const cell=p.add(title,"span","flipCell"),cube=p.add(cell,"span","flipCube");
     cube.style.setProperty("--delay",i*48+"ms");cell.setAttribute("aria-hidden","true");
     p.add(cube,"span","flipFront",ch);
     const face=p.add(cube,"span","flipTop");face.dataset.char=ch;
   }
   const english=p.add(card,"div","english");english.setAttribute("aria-hidden","true");english.lang="en";
   const text=p.add(english,"span","typed",en);
   text.style.setProperty("--letters",en.length);
   text.style.setProperty("--typing",en.length*65+"ms");
   title.onpointerenter=()=>{
     if(!title.classList.contains("arrived"))return;
     title.classList.remove("arrived");void title.offsetWidth;title.classList.add("replay");
   };
   title.addEventListener("animationend",e=>{
     if(e.target===title.lastChild.firstChild){title.classList.add("arrived");title.classList.remove("replay");}
   });
 }
 return {advanced,edges,icon,symbol,group,separator,slider,greeting};
})();
