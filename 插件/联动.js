// One panel per native PDF. Never write annotations or change Lit's global service objects.
var YD = (function(){
"use strict";
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const key=t=>String(t||"").normalize("NFKC").toLowerCase().replace(/<[^>]+>|[^\p{L}\p{N}]/gu,"");
const parts=t=>String(t).split(/\r?\n[ \t]*\r?\n+/).map(s=>s.trim()).filter(Boolean);
const tag=/\[\[\s*YD(\d{4,7})\s*\]\]/gi;
const strip=t=>String(t||"").replace(/\[\[\s*YD\d{4,7}\s*\]\][ \t]*(?:\r?\n)?/gi,"");
function textOf(x){
  if(typeof x==="string")return x;
  if(Array.isArray(x))return x.map(textOf).join(" ");
  if(!x||typeof x!=="object")return "";
  if(x.content!=null)return textOf(x.content);
  return Object.keys(x).filter(k=>/content|text|items|caption/.test(k)).map(k=>textOf(x[k])).join(" ");
}
function flatten(raw){
  const blocks=[];
  if(!Array.isArray(raw))return blocks;
  raw.forEach((page,i)=>{
    for(const b of Array.isArray(page)?page:[page]){
      const box=b?.bbox, n=Number(b?.page_idx??i);
      if(!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite)||box[0]>=box[2]||box[1]>=box[3]||!Number.isInteger(n)||n<0)continue;
      if(/header|footer|page_number|aside|discarded/.test(b.type))continue;
      const kind=/title|heading/.test(b.type)||b.text_level?"h":/image|chart|figure/.test(b.type)?"fig":b.type==="table"?"table":"p";
      const prev=blocks.at(-1);
      if(b.type==="paragraph"&&b.content?.paragraph_content?.length===0&&prev?.kind==="p"&&prev.page===n-1&&box[1]<300){
        prev.tail={page:n,box:box.map(x=>clamp(x/1000,0,1))};
        continue;
      }
      blocks.push({idx:blocks.length,page:n,box:box.map(x=>clamp(x/1000,0,1)),kind,
        reference:b.content?.list_type==="reference_list",asset:b.content?.image_source?.path||b.img_path||"",
        caption:textOf(b.content?.chart_caption||b.content?.image_caption||b.image_caption),
        raw:textOf(b.content||b.text||b.list_items||b.image_caption),text:key(textOf(b.content||b.text||b.list_items||b.image_caption))});
    }
  });
  return blocks;
}
function indexByText(blocks){
  const index=new Map();
  for(const b of blocks){
    for(const k of [b.text.slice(0,18),b.text.slice(0,9),b.text.slice(0,5)]){
      if(!k)continue;
      if(!index.has(k))index.set(k,b);
      else if(index.get(k)!==b)index.set(k,null);
    }
  }
  return s=>index.get(s.slice(0,18))||index.get(s.slice(0,9))||index.get(s.slice(0,5));
}
// Add identifiers only in the request. Strip them before Lit validates and publishes Markdown.
class LinkBook {
  constructor(panel){
    this.p=panel;this.source=panel.source;this.chunks=parts(this.source);
    this.rows=[];this.active=this.chunks.length>1&&!this.source.match(tag);
  }
  prompt(t){
    if(!this.active||typeof t!=="string"||!t.includes(this.source))return t;
    let i=0,math=false,fence=false;
    const body=this.source.split(/(\r?\n[ \t]*\r?\n+)/).map((s,n)=>{
      if(n%2||!s.trim())return s;
      const flag=math||fence;
      if((s.match(/^ *(?:~~~|\x60\x60\x60)/gm)||[]).length%2)fence=!fence;
      if((s.match(/\$\$|\\\[|\\\]/g)||[]).length%2)math=!math;
      i++;return flag?s:"[[YD"+String(i).padStart(5,"0")+"]]\n"+s;
    }).join("");
    return "Keep every [[YD00001]]-style paragraph identifier on a separate line before its own translated block, exactly once, in order. Never merge marked blocks.\n"+t.replace(this.source,()=>body);
  }
  clean(raw){
    if(!this.active)return raw;
    const hits=Array.from(String(raw).matchAll(tag));
    for(let i=0;i<hits.length;i++){
      const id=Number(hits[i][1])-1, src=this.chunks[id];
      if(!src)continue;
      const body=String(raw).slice(hits[i].index+hits[i][0].length,hits[i+1]?.index);
      const a=key(src).slice(0,40),b=key(body).slice(0,32);
      if(a&&b)this.rows.push([a,b]);
    }
    return strip(raw);
  }
  web(c){
    const pipe=Object.create(c.pipeline),tr=pipe.translation=Object.create(c.pipeline.translation);
    const original=tr.llm, llm=tr.llm=Object.create(original);
    llm.complete=async(messages,opts)=>{
      if(opts.purpose!=="translation")return original.complete(messages,opts);
      const result=await original.complete(messages.map(m=>m.role==="user"?{...m,content:this.prompt(m.content)}:m),opts);
      return {...result,text:this.clean(result.text)};
    };
    return pipe;
  }
  async save(){
    const p=this.p;
    if(!this.rows.length||!p.translation||p.source!==this.source)return;
    const {c,U}=bridge(p.win);
    const data={source:U.hashString(this.source),target:U.hashString(p.translation),rows:this.rows};
    try{
      await c.storage.writeJSON(c.storage.path(p.ctx.documentID,"yidu-"+data.target+".json"),data);
      p.pairs=data.rows;p.draw(p.sync.capture());
    }catch(e){Zotero.logError(e);p.note("译文已保存，段落索引未写入，使用近似定位");}
  }
}
async function loadMap(p,c,U){
  p.blocks=[];p.pairs=[];
  if(!p.source)return;
  const id=p.ctx.documentID;
  try{
    p.blocks=flatten(await c.storage.readJSON(c.storage.path(id,"content-list.json"),[]));
    // Content-list rectangles sometimes exclude captions above tables and figures.
    if(p.blocks.some(b=>b.kind==="table"||b.kind==="fig")){
      const pages=(await c.storage.readJSON(c.storage.path(id,"layout.json"),null))?.pdf_info;
      for(const b of p.blocks){
        if(!["table","fig"].includes(b.kind))continue;
        const page=pages?.[b.page],[w,h]=page?.page_size||[];
        if(!w||!h||!Array.isArray(page.para_blocks))continue;
        const block=page.para_blocks.find(x=>x.bbox&&Math.abs(x.bbox[0]/w-b.box[0])<.012&&Math.abs(x.bbox[1]/h-b.box[1])<.012);
        for(const child of block?.blocks||[]){
          if(!child.type?.endsWith("_caption")||!(child.bbox?.[1]>=0))continue;
          const [x,y,r,z]=child.bbox;
          if(b.kind==="fig"&&r>x&&z>y){
            if((r-x)/w<.055&&(z-y)/h<.045)(b.labels??=[]).push([x/w,y/h,r/w,z/h]);
            else if(y/h>=b.box[3]-.004)b.captionTop=y/h;
          }
          b.box[1]=Math.min(b.box[1],y/h);
        }
      }
    }
    if(p.translation){
      const hash=U.hashString(p.translation);
      const rec=await c.storage.readJSON(c.storage.path(id,"yidu-"+hash+".json"),null);
      if(rec?.target===hash&&rec.source===U.hashString(p.source)&&Array.isArray(rec.rows))p.pairs=rec.rows;
    }
  }catch(e){Zotero.logError(e);}
}
function parsePipeline(c){
  // Only this job sees the in-memory ZIP and the selective extractor.
  const pipe=Object.create(c.pipeline), parser=pipe.parser=Object.create(c.parser);
  const base=c.parser.mineru, mi=parser.mineru=Object.create(base);
  mi.buildDataID=()=>"yd-"+Services.uuid.generateUUID().toString().slice(1,-1);
  const win=Zotero.getMainWindow();
  const env={module:{},exports:{},TextDecoder:win.TextDecoder,TextEncoder:win.TextEncoder};
  for(const file of ["assets/vendor/pako/pako_inflate.min.js","src/mineru.js"])
    Services.scriptloader.loadSubScript(c.rootURI+file,env);
  env.pako=env.exports;
  const zip=env.LitMTrans.MinerUInternals;
  if(!zip?.readPortableZipEntry||!env.pako?.inflateRaw)throw Error("当前解析模块不支持选择性解压");
  const buffers=new Map();
  mi.storage=Object.create(base.storage);
  mi.storage.writeBytes=async function(path,bytes,...args){
    if(PathUtils.filename(path)==="mineru-result.zip"){buffers.set(path,bytes);return;}
    return base.storage.writeBytes(path,bytes,...args);
  };
  mi.extractZip=async function(path,dir){
    const memory=buffers.get(path);
    buffers.delete(path);
    try{
      const archive=zip.readPortableZip(memory||await IOUtils.read(path));
      await this.storage.ensureDir(dir);
      for(const name of archive.entries.keys()){
        // Filter before inflating, including nested and upper-case PDF names.
        if(!/\.(?:md|json|png|jpe?g|jp2|webp|gif|bmp|svg)$/i.test(name))continue;
        const pieces=name.split(/[\\/]/);
        if(pieces.some(s=>!s||/[. ]$|[:\x00-\x1f]/.test(s)||/^(?:con|prn|aux|nul|lpt\d|com\d)\./i.test(s)))continue;
        const dest=PathUtils.join(dir,...pieces);
        await this.storage.ensureDir(PathUtils.parent(dest));
        await this.storage.writeBytes(dest,zip.readPortableZipEntry(archive,name));
      }
    }finally{
      if(!memory&&PathUtils.filename(path)==="mineru-result.zip")
        await IOUtils.remove(path,{ignoreAbsent:true});
    }
  };
  mi.mergeUploadPartResults=async function(results,id,stage,signal){
    try{return await base.mergeUploadPartResults.call(this,results,id,stage,signal);}
    finally{
      // Only remove this job's temporary files. Never walk the live library.
      const raw=PathUtils.join(stage,"mineru-result");
      if(stage!==this.storage.documentDir(id)&&results.length&&results.every(r=>PathUtils.parent(PathUtils.parent(r.extractDir))===raw))
        await IOUtils.remove(raw,{recursive:true,ignoreAbsent:true});
    }
  };
  return pipe;
}
function align(p){
  const bs=p.blocks||[];
  if(!bs.length)return [];
  const nodes=Array.from(p.paper.querySelectorAll(":scope > :not(ol,ul), :scope > ol > li, :scope > ul > li"))
    .filter(n=>n.textContent.trim()||n.querySelector("img"));
  if(!nodes.length)return [];
  const rows=nodes.map((el,i)=>({el,i,text:key(el.textContent),kind:/^h[1-6]$/.test(el.localName)?"h":el.querySelector("img")?"fig":el.localName==="table"?"table":"p"}));
  const find=indexByText(bs), paired=new Map();
  if(!p.original)for(const [src,tgt] of p.pairs||[]){
    const match=find(src);
    if(match)paired.set(tgt.slice(0,16),match);
  }
  for(const kind of ["h","fig","table"]){
    const from=bs.filter(b=>b.kind===kind),to=rows.filter(r=>r.kind===kind);
    if(from.length===to.length)to.forEach((r,i)=>{r.b=from[i];r.quality="结构";});
    // Extra anchors change where detached captions land at a column break.
    // Only use them to locate missing panels in a recoverable composite.
    else if(kind==="fig"&&p.study?.figures?.groups.length){
      for(const r of to){
        const b=p.study.figures.identify(r.el);
        if(b){r.b=b;r.quality="结构";}
      }
    }
  }
  for(const r of rows){
    if(r.b)continue;
    const b=paired.get(r.text.slice(0,16))||find(r.text);
    if(b&&b.kind===r.kind){r.b=b;r.quality="文本";}
  }
  // Match within each titled section before using relative lengths.
  // A page break can split a single paragraph into two MinerU rectangles.
  let a=-1,start=0;
  for(let i=0;i<=rows.length;i++){
    const end=rows[i];
    if(end&&(!end.b||end.kind!=="h"))continue;
    const z=end?end.b.idx:bs.length;
    if(i-start===z-a-1)for(let j=start;j<i;j++){
      const r=rows[j],b=bs[a+1+j-start];
      if(!r.b&&b?.kind===r.kind){r.b=b;r.quality="段序";}
    }
    a=z;start=i+1;
  }
  // Keep a monotone set of anchors, with section boundaries taking priority.
  let limit=bs.length;
  for(let i=rows.length-1;i>=0;i--){
    const r=rows[i];
    if(r.b?.kind==="h")limit=r.b.idx;
    else if(r.b&&r.b.idx>=limit)r.b=null;
  }
  let prev=-1,first=0;
  for(let i=0;i<=rows.length;i++){
    const next=rows[i];
    if(next&&!next.b)continue;
    if(next&&next.b.idx<=prev){next.b=null;continue;}
    const stop=next?next.b.idx:bs.length;
    const count=i-first,num=stop-prev-1;
    const lengths=rows.slice(first,i).map(r=>Math.max(12,r.text.length)),total=lengths.reduce((a,b)=>a+b,0);
    let cum=0;
    for(let j=first;j<i;j++){
      const r=rows[j],w=lengths[j-first];
      const k=count===num?j-first:Math.floor((cum+.5*w)/total*num);
      r.b=bs[clamp(prev+1+k,0,Math.min(bs.length-1,Math.max(prev+1,stop-1)))];
      r.quality=count===num?"段序":"估算";
      cum+=w;
    }
    prev=stop;first=i+1;
  }
  // Lit wraps a table in a div and sometimes emits its caption separately.
  // An empty continuation box following it belongs to the previous column.
  for(let i=1;i<rows.length;i++){
    const r=rows[i],prev=rows[i-1];
    if(r.el.querySelector("table")&&prev.b?.kind==="table"&&r.b?.kind==="p"&&!r.b.text){
      r.b=prev.b;r.quality="结构";
    }
  }
  // A translation can join the last paragraph on the left and the first on the right.
  // Preserve both boxes and insert a reading point inside the translated paragraph.
  for(let i=0;i<bs.length-1;i++){
    const a=bs[i],b=bs[i+1];
    if(a.page!==b.page||a.kind!=="p"||b.kind!=="p"||a.box[2]>.52||b.box[0]<.48||a.box[1]-b.box[1]<.15)continue;
    const linked=rows.filter(r=>r.b===a||r.b===b);
    if(linked.length!==1||linked[0].kind!=="p"||!a.text)continue;
    const row=linked[0];
    if(b.text&&/[。！？.!?]\s*$/.test(a.raw)&&row.b===a)continue;
    const area=q=>(q[2]-q[0])*(q[3]-q[1]);
    const fraction=b.text?a.text.length/(a.text.length+b.text.length):area(a.box)/(area(a.box)+area(b.box));
    row.b={...a,tail:b};row.split={b,fraction:clamp(fraction,.05,.95)};
  }
  return rows.filter(r=>r.b);
}

class Link {
  constructor(p,btn){
    this.p=p;this.w=p.win;this.rows=[];this.unbind=[];
    this.enabled=Zotero.Prefs.get("yidu.sync")!==false;
    this.button=btn(p.bottom,"同步滚动","切换双向同步滚动，右键临时高亮对应段落",()=>{
      if(p.study.sheets){
        p.study.oldSync=!p.study.oldSync;
        Zotero.Prefs.set("yidu.sync",p.study.oldSync);
        this.button.setAttribute("aria-checked",String(p.study.oldSync));
        if(p.study.oldSync)p.study.layoutFollow("pdf",true);
        return;
      }
      this.stopMotion();this.wheelStart=null;this.landing=null;this.pdfPin=null;this.consumed=null;this.enabled=!this.enabled;Zotero.Prefs.set("yidu.sync",this.enabled);this.label();
      if(this.enabled)this.follow("pdf",true);
    },"sync");
    this.label();
    this.column="left";this.echo={};
    this.bind(p.scroll,"scroll",()=>this.follow("tr"));
    this.bind(p.scroll,"click",e=>{
      if(e.detail!==1||e.button||p.original||p.busy||e.target.closest?.("a,button,input")||!p.win.getSelection().isCollapsed)return;
      const layout=p.study.sheets;
      const el=layout?e.target.closest?.(".block > *"):this.rows.find(r=>r.el.contains(e.target))?.el;
      const row=layout?p.study.links.get(el):this.rows.find(r=>r.el===el);
      if(row)this.sentence(row,el,{x:e.clientX,y:e.clientY}).catch(err=>Zotero.debug(String(err)));
    });
    this.bind(p.scroll,"contextmenu",e=>{
      if(e.shiftKey||p.hidden||e.target.closest?.("a"))return;
      const row=p.study.sheets?p.study.links.get(e.target.closest?.(".block > *")):this.rows.find(x=>x.el.contains(e.target));
      const sel=p.win.getSelection(),selected=sel&&!sel.isCollapsed&&p.scroll.contains(sel.anchorNode)?sel.toString():"";
      if(!row&&!selected)return;
      e.preventDefault();e.stopPropagation();
      if(row&&Zotero.Prefs.get("yidu.rightMark")!==false)this.select(row);else this.clear();
      p.tools.showContext(row,e,selected);
    });
    this.bind(p.paper,"load",()=>this.schedule(),true);
    this.intent(p.scroll,"tr");
    this.attach();
    this.check=this.w.setInterval(()=>{if(!p.hidden&&!p.dead){this.attach();this.theme();}},500);
  }
  label(){
    this.button.removeAttribute("aria-pressed");
    this.button.setAttribute("aria-checked",String(this.enabled));
    this.button.textContent="同步";
    this.button.disabled=!this.rows.length;
    this.button.title=this.rows.length?"开关双向同步，右键临时高亮对应段落，原文滚轮所在栏优先":"尚无可用段落坐标";
  }
  bind(el,name,f,opt=false){
    el.addEventListener(name,f,opt,true);
    this.unbind.push(()=>el.removeEventListener(name,f,opt));
  }
  intent(el,side){
    for(const name of ["wheel","keydown","touchstart"])this.bind(el,name,e=>{
      if(this.p.hidden||e.ctrlKey||e.metaKey)return;
      if(name==="keydown"&&!["ArrowUp","ArrowDown","PageUp","PageDown","Home","End"," "].includes(e.key))return;
      if(name==="wheel"&&!e.deltaY)return;
      if(this.motion?.side===side)this.stopMotion();
      this.pending=null;this.pause=0;delete this.echo[side];
      if(side==="pdf"&&name==="wheel"){
        const page=e.target.closest?.(".page")||el.ownerDocument.elementFromPoint(e.clientX,e.clientY)?.closest?.(".page");
        if(!page)return;
        const r=page.getBoundingClientRect(),x=(e.clientX-r.left)/r.width;
        // A stationary wheel over the left column must not turn the same page twice.
        if(this.pdfPin&&(this.pdfPin.page!==Number(page.dataset.pageNumber)-1||Math.abs(e.clientX-this.pdfPin.x)>48||e.deltaY<0))this.pdfPin=null;
        const pinned=!!this.pdfPin||this.landing?.page===Number(page.dataset.pageNumber)-1&&e.deltaY>0;
        if(!pinned&&(x<.47||x>.53))this.column=x<.5?"left":"right";
      }
      if(name==="wheel")this.tryTurn(side,e);
      else{this.stopMotion();this.landing=null;}
    },{capture:true,passive:false});
  }
  tryTurn(side,e){
    this.wheelStart=null;
    if(!this.enabled||this.p.renderingLive||!this.turns?.length||e.shiftKey||e.altKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))return false;
    const pdf=side==="pdf",s=this.p.scroll,c=this.container;
    if(this.turning){
      // Keep the translation under native wheel control, even during the return.
      if(e.deltaY>0){
        if(pdf){e.preventDefault();e.stopPropagation();}
        return true;
      }
      this.stopMotion();
    }
    if(e.deltaY<0||pdf&&this.column!=="left")return false;
    const h=c.clientHeight,step=Math.min(h*.22,e.deltaY*(e.deltaMode===1?20:e.deltaMode===2?h:1));
    if(!pdf)this.wheelStart={top:s.scrollTop,time:this.w.performance.now()};
    const turn=this.turns.find(t=>{
      if((!pdf&&t.idx===this.consumed)||t.idx===this.landing?.idx)return false;
      const y=t.b-s.scrollTop;
      if(!pdf)return y>=s.clientHeight*.28&&y<=s.clientHeight*.58+1;
      const remaining=t.bottom-c.scrollTop;
      return c.scrollTop>t.a+8&&remaining>0&&
        (remaining<=h*.58+step||y>0&&y<=s.clientHeight*.58+1);
    });
    if(!turn)return false;
    if(pdf){e.preventDefault();e.stopPropagation();}
    this.startTurn(turn,pdf?e.clientX:null);
    return true;
  }
  startTurn(turn,pointer){
    this.stopMotion();this.clear();this.wheelStart=null;
    const s=this.p.scroll,c=this.container,fromA=c.scrollTop;
    const dy=this.pdfGuide()-s.clientHeight*.28;
    // Only a PDF-driven turn may need to bring an offscreen translation into view.
    if(pointer!=null&&(turn.b-s.scrollTop<0||turn.b-s.scrollTop>s.clientHeight))
      this.write("tr",s,turn.b-s.clientHeight*.58);
    this.column="right";this.driver=pointer==null?"tr":"pdf";this.turning=true;
    this.landing={...turn,dy};this.consumed=turn.idx;
    this.pdfPin=pointer==null?null:{page:turn.page,x:pointer};
    const t0=this.w.performance.now(),duration=this.w.matchMedia("(prefers-reduced-motion: reduce)").matches?0:245;
    const tick=()=>{
      if(this.p.dead||this.p.hidden||!this.enabled){this.stopMotion();return;}
      const t=duration?clamp((this.w.performance.now()-t0)/duration,0,1):1;
      const k=t*t*t*(10+t*(-15+6*t));
      const dest=turn.a-(turn.b-s.scrollTop)-dy;
      this.write("pdf",c,fromA+(dest-fromA)*k);
      if(t<1)this.frame=this.w.requestAnimationFrame(tick);
      else{
        this.turning=false;this.frame=null;
        if(turn.b-s.scrollTop<s.clientHeight*.28)this.follow("tr",true);
      }
    };
    tick();
  }
  attach(){
    const view=this.p.reader._internalReader?._primaryView;
    const raw=view?._iframeWindow,win=raw?.wrappedJSObject||raw;
    const viewer=win?.PDFViewerApplication?.pdfViewer;
    const container=win?.document?.getElementById("viewerContainer");
    if(!viewer||!container||this.viewer===viewer)return;
    this.viewer=viewer;this.view=view;this.pdf=win;this.container=container;
    this.bind(container,"scroll",()=>this.follow("pdf"));
    this.intent(container,"pdf");
    this.bind(container,"click",e=>{
      if(e.button||e.detail!==1||this.p.original||this.p.hidden||this.view._selectionRanges?.length||e.target.closest?.("a,.annotation"))return;
      const pg=e.target.closest?.(".page");if(!pg)return;
      const page=Number(pg.dataset.pageNumber)-1,r=pg.getBoundingClientRect();
      const x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
      const row=this.rows.find(q=>[q.b,q.b.tail].some(b=>b?.page===page&&b.box[0]<=x&&x<=b.box[2]&&b.box[1]<=y&&y<=b.box[3]));
      if(!row)return;
      const el=this.p.study.sheets?[...this.p.study.sheets.querySelectorAll(".block > *")].find(n=>this.p.study.links.get(n)===row):row.el;
      if(el)this.sentence(row,el,{page,x,y}).catch(err=>Zotero.debug(String(err)));
    },true);
    this.bind(container,"contextmenu",e=>{
      if(e.shiftKey||Zotero.Prefs.get("yidu.rightMark")===false||this.p.hidden||this.view._selectionRanges?.length||e.target.closest?.("a,.annotation,[data-annotation-id]"))return;
      const pg=e.target.closest?.(".page")||container.ownerDocument.elementFromPoint(e.clientX,e.clientY)?.closest?.(".page");
      if(!pg)return;
      const page=Number(pg.dataset.pageNumber)-1,rect=pg.getBoundingClientRect();
      const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height;
      let found,best=.0006;
      for(const row of this.rows){
        const region=[row.b,row.b.tail].find(b=>b?.page===page&&x>=b.box[0]-.02&&x<=b.box[2]+.02);
        if(region?.page!==page)continue;
        const [x0,y0,x1,y1]=region.box;
        const d=Math.max(x0-x,0,x-x1)**2+Math.max(y0-y,0,y-y1)**2;
        if(d<best){best=d;found=row;}
      }
      if(found){e.preventDefault();e.stopPropagation();this.select(found);}
    },true);
    this.ro=new this.w.ResizeObserver(()=>this.fitLater());
    this.ro.observe(container);
    this.resizePaper=new this.w.ResizeObserver(()=>this.schedule());
    this.resizePaper.observe(this.p.paper);
    this.theme();if(!this.p.hidden)this.open();
  }
  theme(){
    const t=this.pdf?.theme;
    const dark=this.w.matchMedia("(prefers-color-scheme: dark)").matches;
    const fallback=this.pdf&&"theme" in this.pdf?false:dark;
    const bg=t?.background||(fallback?"#242424":"#ffffff");
    const fg=t?.foreground||(fallback?"#eeeeee":"#121212");
    const stamp=[bg,fg,t?.invertImages].join("|");
    if(this.stamp===stamp)return;
    this.stamp=stamp;this.p.study?.scene?.reader?.applyTheme({background:bg});
    const style=this.p.host.style;
    style.setProperty("--paper",bg);style.setProperty("--ink",fg);
    style.setProperty("--picture",t?.invertImages?"invert(1) hue-rotate(180deg)":"none");
    const h=bg.match(/^#(..)(..)(..)/);
    const dim=h?(.299*parseInt(h[1],16)+.587*parseInt(h[2],16)+.114*parseInt(h[3],16)<132):dark;
    this.p.study?.themeImages();
    this.tint=dim?"rgba(76,146,255,.24)":"rgba(25,102,210,.16)";
    style.colorScheme=dim?"dark":"light";
    style.setProperty("--accent",dim?"#d6dfeb":"#344351");
  }
  open(){
    if(!this.viewer)return;
    this.previous=this.viewer.currentScaleValue||this.viewer.currentScale||"auto";
    this.fitLater();
  }
  fitLater(){
    if(this.p.hidden||this.p.dead||!this.container?.clientWidth)return;
    this.pause=Date.now()+250;
    this.w.clearTimeout(this.zoomTimer);
    this.zoomTimer=this.w.setTimeout(()=>{
      if(this.p.hidden||this.p.dead||!this.container.clientWidth)return;
      if(this.viewer.currentScaleValue!=="page-width"||this.fitWidth!==this.container.clientWidth)
        this.viewer.currentScaleValue="page-width";
      this.fitWidth=this.container.clientWidth;
      this.schedule();
    },110);
  }
  close(){
    this.stopMotion();this.clear();
    this.w.clearTimeout(this.zoomTimer);
    try{if(this.viewer&&this.previous)this.viewer.currentScaleValue=this.previous;}catch{}
    this.previous=null;
  }
  dispose(){
    this.close();
    this.w.clearInterval(this.check);this.w.clearTimeout(this.p.posTimer);
    this.w.clearTimeout(this.timer);
    this.ro?.disconnect();this.resizePaper?.disconnect();
    for(const off of this.unbind)try{off();}catch{}
    this.unbind=[];
  }
  capture(){
    const s=this.p.scroll;
    if(!s.clientHeight||!this.p.paper.firstElementChild)return null;
    this.update();
    const y=s.scrollTop+s.clientHeight*.28;
    const rows=this.rows.filter((r,i)=>Number.isFinite(r.btop)&&r.b.idx!==this.rows[i-1]?.b.idx);
    const a=rows.filter(r=>r.btop<=y+1.5).at(-1)||rows[0];
    const z=rows.find(r=>r.btop>y+1.5);
    const max=s.scrollHeight-s.clientHeight;
    return {idx:a?.b.idx,within:a?clamp((y-a.btop)/Math.max(1,(z?.btop??s.scrollHeight)-a.btop),0,1):0,
      ratio:max>0?s.scrollTop/max:0};
  }
  restore(saved){
    const s=this.p.scroll;
    this.update();
    const max=s.scrollHeight-s.clientHeight;
    let y=saved.ratio*max;
    if(saved.idx!=null&&saved.ratio>0&&saved.ratio<.9999){
      const r=this.rows.find(x=>x.b.idx===saved.idx);
      if(r&&Number.isFinite(r.btop)){
        const end=this.rows.find(q=>q.b.idx!==r.b.idx&&q.btop>r.btop)?.btop??s.scrollHeight;
        y=r.btop+(end-r.btop)*saved.within-s.clientHeight*.28;
      }
    }
    this.write("tr",s,y);
  }
  map(saved=null){
    this.stopMotion();this.turns=[];this.wheelStart=null;this.landing=null;this.consumed=null;this.pdfPin=null;this.pending=saved;
    for(const fig of this.p.paper.querySelectorAll("figure[data-xi-restored]"))fig.remove();
    this.clear();this.points=[];this.rows=this.p.renderingLive?[]:align(this.p);
    if(this.rows.length&&!this.p.original)this.p.study.restoreFigures(this.rows);
    if(this.rows.length)this.p.study.figures?.apply(this.rows);
    this.label();
    if(saved)this.restore(saved);
    this.schedule();
  }
  schedule(){
    this.w.clearTimeout(this.timer);
    this.timer=this.w.setTimeout(()=>{
      if(this.p.study.sheets||this.p.hidden||this.p.dead||this.p.renderingLive)return;
      if(this.pending){
        const saved=this.pending;
        this.restore(saved);
        if(saved.reflow&&this.enabled){
          this.follow("tr",true);
          this.pending=saved;
        }
        return;
      }
      this.update();
      this.follow(this.driver||"pdf",true);
    },145);
  }
  beforeReflow(){
    if(this.p.study.sheets||this.p.hidden||!this.rows.length)return;
    this.stopMotion();this.wheelStart=null;this.landing=null;this.pdfPin=null;this.pending??=this.capture();
    if(this.pending)this.pending.reflow=true;
    this.pause=Date.now()+300;
    this.clear();
  }
  update(){
    if(!this.container||!this.rows.length)return;
    const c=this.container,s=this.p.scroll;
    const y=c.scrollTop-c.getBoundingClientRect().top,top=s.scrollTop-s.getBoundingClientRect().top;
    const pages=new Map(),points=[];
    for(const row of this.rows){
      const {page,box}=row.b;
      if(!pages.has(page))pages.set(page,this.viewer.getPageView(page)?.div?.getBoundingClientRect());
      const rect=pages.get(page);
      if(!rect?.height)continue;
      row.a=y+rect.top+box[1]*rect.height;
      row.z=y+rect.top+box[3]*rect.height;
      row.btop=top+row.el.getBoundingClientRect().top;
      const col=box[2]<=.52&&box[0]<.39?"left":box[0]>=.48&&box[2]>.61?"right":null;
      if(points.at(-1)?.idx===row.b.idx||points.at(-1)?.b>=row.btop)continue;
      points.push({a:row.a,bottom:row.z,b:row.btop,idx:row.b.idx,col,page});
      if(row.split){
        const {b,fraction}=row.split;
        const SH=bridge(this.p.win).SH,{text,nodes}=SH.textOffsets(row.el);
        let at=Math.floor(fraction*text.length);
        // Prefer a repeated grant number / DOI as the right-side anchor.
        for(const token of b.raw.match(/[A-Za-z]*\d[\w-]{5,}/g)||[]){
          const k=text.indexOf(token);
          if(k>0&&text.indexOf(token,k+1)<0){
            const before=text.slice(0,k);
            const cut=Math.max(...["、","，","；","。",",",";"].map(c=>before.lastIndexOf(c)))+1;
            if(cut>0&&Math.abs(cut-at)<text.length*.28)at=cut;
            break;
          }
        }
        const line=SH.textRange(nodes,at,at+1)?.getBoundingClientRect();
        const splitTop=line?.height?top+line.top:row.btop+row.el.getBoundingClientRect().height*fraction;
        points.push({a:y+rect.top+b.box[1]*rect.height,bottom:y+rect.top+b.box[3]*rect.height,
          b:Math.max(row.btop+1,splitTop),idx:b.idx,col:"right",page,inside:true});
      }
    }
    // Only count a split when both sides contain substantial overlapping text.
    const spans=new Map();
    for(const b of this.p.blocks){
      const [x,y,x2,y2]=b.box;
      if(x2-x<.24||x2-x>.52)continue;
      if(!spans.has(b.page))spans.set(b.page,{left:[1,0],right:[1,0]});
      const span=x2<=.52?spans.get(b.page).left:x>=.48?spans.get(b.page).right:null;
      if(span){span[0]=Math.min(y,span[0]);span[1]=Math.max(y2,span[1]);}
    }
    for(const pt of points){
      const pair=spans.get(pt.page);
      if(!pair||Math.min(pair.left[1],pair.right[1])-Math.max(pair.left[0],pair.right[0])<.04)pt.col=null;
    }
    // PDF y can run backwards at a column break. Keep reading order in one
    // direction and two independent page tracks in the opposite direction.
    this.points=points;
    this.turns=[];
    for(let i=1;i<points.length;i++){
      const r=points[i],l=points[i-1];
      if(l.page===r.page&&l.col==="left"&&r.col==="right"&&l.a-r.a>pages.get(r.page).height*.15){
        this.turns.push({...r,bottom:l.bottom});
      }
    }
    this.tracks={};
    for(const col of ["left","right"]){
      const track=[];
      for(const pt of points){
        if(pt.col&&pt.col!==col)continue;
        if(!track.length||pt.a>track.at(-1).a+1)track.push(pt);
      }
      this.tracks[col]=track;
    }
  }
  pdfGuide(){
    // The translation toolbar may wrap. Use a common screen line in both frames.
    const dy=this.p.scroll.getBoundingClientRect().top-this.p.host.getBoundingClientRect().top;
    const py=this.view._iframe?.getBoundingClientRect().top??this.pdf.frameElement?.getBoundingClientRect().top??dy;
    return clamp(this.p.scroll.clientHeight*.28+dy-py,0,this.container.clientHeight*.8);
  }
  write(side,el,pos){
    el.scrollTop=Math.round(clamp(pos,0,Math.max(0,el.scrollHeight-el.clientHeight)));
    this.echo[side]=el.scrollTop;
  }
  stopMotion(){
    if(this.frame!=null)this.w.cancelAnimationFrame(this.frame);
    this.frame=null;this.motion=null;this.turning=false;
  }
  move(side,el,pos,immediate){
    pos=clamp(pos,0,Math.max(0,el.scrollHeight-el.clientHeight));
    // Update the destination without restarting on every touchpad event.
    if(!immediate&&this.motion?.side===side){this.motion.pos=pos;return;}
    this.stopMotion();
    const distance=Math.abs(pos-el.scrollTop);
    if(distance<=1)return;
    if(immediate||distance<el.clientHeight*.28||this.w.matchMedia("(prefers-reduced-motion: reduce)").matches){
      this.write(side,el,pos);return;
    }
    const motion=this.motion={side,pos};
    let last=this.w.performance.now();
    const tick=()=>{
      if(this.p.dead||this.p.hidden||!this.enabled){this.stopMotion();return;}
      const now=this.w.performance.now(),delta=motion.pos-el.scrollTop;
      const t=1-Math.exp(-Math.max(1,now-last)/26);
      last=now;
      if(Math.abs(delta)*t<.8||Math.abs(delta)<=2){this.write(side,el,motion.pos);this.stopMotion();return;}
      this.write(side,el,el.scrollTop+delta*t);
      this.frame=this.w.requestAnimationFrame(tick);
    };
    this.frame=this.w.requestAnimationFrame(tick);
  }
  follow(side,force=false){
    if(this.p.study.sheets)return this.p.study.layoutFollow(side,force);
    const p=this.p;
    if(!this.enabled||p.hidden||p.dead||p.renderingLive||!this.rows.length||!this.container?.clientHeight||!p.scroll.clientHeight)return;
    const pdf=side==="pdf",from=pdf?this.container:p.scroll,to=pdf?p.scroll:this.container;
    if(this.turning&&!force)return;
    if(force)this.stopMotion();
    if(!force&&(Date.now()<this.pause||Math.abs(this.echo[side]-from.scrollTop)<1.5))return;
    if(!this.points?.length)this.update();
    const list=pdf?this.tracks?.[this.column]:this.points;
    if(!list?.length)return;
    delete this.echo[side];this.driver=side;this.pending=null;
    if(!pdf){
      this.pdfPin=null;
      if(this.consumed!=null&&this.turns.find(t=>t.idx===this.consumed)?.b-from.scrollTop>from.clientHeight*.78)this.consumed=null;
    }
    const x=pdf?"a":"b",y=pdf?"b":"a";
    let guide=p.scroll.clientHeight*.28,pg=this.pdfGuide();
    // Native smooth scrolling may cross the threshold after the wheel event.
    const wheel=this.wheelStart;
    if(!pdf&&!force&&wheel&&this.w.performance.now()-wheel.time<500&&from.scrollTop>wheel.top){
      const line=from.clientHeight*.58+1;
      const turn=this.turns.find(t=>t.idx!==this.consumed&&t.b-wheel.top>line&&
        t.b-from.scrollTop<=line&&t.b-from.scrollTop>=guide);
      if(turn){this.startTurn(turn,null);return;}
    }
    const landed=this.landing;
    if(landed){
      // Keep the heading on the same screen line until it passes the normal guide.
      const pos=(pdf?landed.a-landed.dy:landed.b)-from.scrollTop;
      if(pos>p.scroll.clientHeight*.78||pos<guide-1)this.landing=null;
      else{
        this.column="right";
        this.move(pdf?"tr":"pdf",to,pdf?landed.b-pos:landed.a-pos-landed.dy,true);
        return;
      }
    }
    const origin=pdf?pg:guide,offset=pdf?guide:pg;
    const at=from.scrollTop+origin,end=from.scrollHeight-from.clientHeight+origin;
    let lo=0,hi=list.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(list[mid][x]<=at)lo=mid+1;else hi=mid;
    }
    let l=list[lo-1],r=list[lo];
    if(!pdf&&l?.col)this.column=l.col;
    if(!l||l[x]<origin)l={[x]:origin,[y]:offset};
    if(!r||r[x]>end)r={[x]:end,[y]:to.scrollHeight-to.clientHeight+offset};
    let fraction=clamp((at-l[x])/Math.max(1,r[x]-l[x]),0,1);
    if(!pdf&&r[y]<l[y]){
      // Stay with the left column until the wheel gesture or a direct seek to the next block.
      if(l.page===r.page&&l.col==="left"&&r.col==="right"){
        this.move("pdf",to,l.a+fraction*Math.max(0,l.bottom-l.a)-offset,force);return;
      }
      else fraction=fraction*fraction*(3-2*fraction);
    }
    const dest=l[y]+fraction*(r[y]-l[y])-offset;
    this.move(pdf?"tr":"pdf",to,dest,force);
  }
  async sentence(row,el,point){
    const p=this.p;
    if(!p.translation||Zotero.Prefs.get("yidu.sentence")===false||!["p","h"].includes(row.b.kind)||row.quality==="估算")return;
    this.clear();const rev=this.seq;
    const {SH}=bridge(p.win),{nodes,sentenceText}=SH.textOffsets(el,".katex-mathml",true);
    if(!nodes.length)return;
    const glyphs=[];let raw="";
    for(const b of [row.b,row.b.tail].filter(Boolean)){
      const view=this.viewer.getPageView(b.page),v=view?.viewport;
      if(!v||v.rotation)return;
      const data=await this.viewer.pdfDocument.getPageData(Components.utils.cloneInto({pageIndex:b.page},this.pdf));
      if(rev!==this.seq||p.dead||p.hidden)return;
      const [x0,y0,x1,y1]=b.box;
      for(const c of data.chars){
        if(!c.rect||!c.u)continue;
        const [a,f]=v.convertToViewportPoint(c.rect[0],c.rect[1]),[g,h]=v.convertToViewportPoint(c.rect[2],c.rect[3]);
        const x=(a+g)/2/v.width,y=(f+h)/2/v.height;
        if(x<x0||y<y0||x>x1||y>y1)continue;
        glyphs.push({at:raw.length,page:b.page,x,y,left:Math.min(a,g)/v.width,top:Math.min(f,h)/v.height,right:Math.max(a,g)/v.width,bottom:Math.max(f,h)/v.height});
        raw+=c.u+(c.spaceAfter||c.lineBreakAfter?" ":"");
      }
      raw+=" ";
    }
    if(!raw.trim()||!el.isConnected)return;
    const pairs=SH.pairs(raw,sentenceText);
    let pair=null;
    if(point.page!=null){
      const dist=g=>(g.x-point.x)**2+(g.y-point.y)**2;
      const hit=glyphs.filter(g=>g.page===point.page).sort((a,b)=>dist(a)-dist(b))[0];
      pair=pairs.find(q=>hit&&q.sourceStart<=hit.at&&hit.at<q.sourceEnd);
    }else{
      for(const q of pairs){
        const range=SH.textRange(nodes,q.start,q.end);
        if(range&&[...range.getClientRects()].some(r=>point.x>=r.left&&point.x<=r.right&&point.y>=r.top&&point.y<=r.bottom)){pair=q;break;}
      }
    }
    if(!pair)return;
    const lines=[];
    for(const g of glyphs){
      if(g.at<pair.sourceStart||g.at>=pair.sourceEnd)continue;
      const last=lines.at(-1);
      if(last&&last.page===g.page&&Math.abs(g.y-last.y)<.004&&g.left-last.right<.035)last.right=Math.max(g.right,last.right);
      else lines.push({...g});
    }
    const mark=(root,x,y,w,h,unit)=>{
      if(!root||w<=0||h<=0)return;
      const m=root.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml","div");
      m.style.cssText="position:absolute;pointer-events:none;z-index:14;border-radius:3px;background:"+this.tint+";transition:opacity .32s";
      Object.assign(m.style,{left:x+unit,top:y+unit,width:w+unit,height:h+unit});root.append(m);this.marks.push(m);
    };
    for(const l of lines)mark(this.viewer.getPageView(l.page).div,l.left*100,l.top*100,(l.right-l.left)*100,(l.bottom-l.top)*100,"%");
    const s=p.scroll,area=s.getBoundingClientRect();
    for(const r of SH.textRange(nodes,pair.start,pair.end)?.getClientRects()||[])mark(s,r.left-area.left+s.scrollLeft,r.top-area.top+s.scrollTop,r.width,r.height,"px");
    if(pair.region)p.note("句子拆合较多 · 已按段对照");
    this.fadeTimer=this.w.setTimeout(()=>{for(const m of this.marks)m.style.opacity="0";},2450);
    this.clearTimer=this.w.setTimeout(()=>this.clear(),2850);
    return pair;
  }
  clear(){
    this.seq=(this.seq||0)+1;
    this.w.clearTimeout(this.fadeTimer);this.w.clearTimeout(this.clearTimer);
    for(const m of this.marks||[])m.remove();
    this.marks=[];
  }
  displayElement(row){
    const study=this.p.study;
    return study.sheets?[...study.sheets.querySelectorAll(".block > *")].find(n=>study.links.get(n)===row):row?.el;
  }
  select(row){
    this.clear();
    const p=this.p,{page,box,tail}=row.b;
    const paint=(root,left,top,width,height)=>{
      if(!root)return;
      const el=root.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml","div");
      el.setAttribute("aria-hidden","true");
      el.style.cssText="pointer-events:none;position:absolute;z-index:15;box-sizing:border-box;border-radius:4px;background:"+this.tint+";transition:opacity 480ms ease-out;";
      Object.assign(el.style,{left,top,width,height});
      root.append(el);this.marks.push(el);
    };
    const pdf=(n,b)=>paint(this.viewer?.getPageView(n)?.div,(100*b[0]-.4)+"%",(100*b[1]-.18)+"%",((b[2]-b[0])*100+.8)+"%",((b[3]-b[1])*100+.36)+"%");
    pdf(page,box);
    if(tail)pdf(tail.page,tail.box);
    const rect=this.displayElement(row).getBoundingClientRect(),s=p.scroll,area=s.getBoundingClientRect();
    paint(s,(rect.left-area.left+s.scrollLeft-7)+"px",(rect.top-area.top+s.scrollTop-3)+"px",(rect.width+14)+"px",(rect.height+6)+"px");
    this.fadeTimer=this.w.setTimeout(()=>{for(const m of this.marks)m.style.opacity="0";},1400);
    this.clearTimer=this.w.setTimeout(()=>this.clear(),2150);
  }
}
return {Link,LinkBook,loadMap,parsePipeline,strip,flatten,align};
})();
