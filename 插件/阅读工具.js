var ReaderTools=class {
  constructor(p,main,btn){
    this.p=p;this.btn=btn;this.help=p.help;
    this.toc=btn(p.bottom,"目录","查看章节并跳转",()=>this.toggle("toc"),"toolsBtn");
    p.bottom.prepend(this.toc);
    this.files=btn(p.bottom,"文件","当前文献的缓存和附件",()=>this.toggle("files"),"toolsBtn");
    this.drawer=p.add(main,"aside","drawer");this.drawer.hidden=true;
    this.drawer.setAttribute("role","dialog");
    this.drawer.addEventListener("keydown",e=>{
      if(e.key==="Escape"){const owner=this.owner;this.close();owner?.focus();e.stopPropagation();return;}
      if(!["ArrowDown","ArrowUp"].includes(e.key)||e.target.matches("input,select,textarea"))return;
      const all=[...this.drawer.querySelectorAll("button:enabled")].filter(b=>b.clientWidth);
      if(!all.length)return;
      e.preventDefault();all[(all.indexOf(e.target)+(e.key==="ArrowDown"?1:-1)+all.length)%all.length].focus();
    });
    p.root.addEventListener("keydown",e=>{if(e.key==="Escape")this.popup?.remove();});
    this.drawer.addEventListener("pointerdown",e=>e.stopPropagation());
    p.scroll.addEventListener("scroll",()=>this.popup?.remove());
    this.dismiss=e=>{if(!this.popup?.contains(e.target))this.popup?.remove();if(this.kind&&e.target!==this.toc&&e.target!==this.files&&e.target!==this.help&&e.target!==p.go&&!p.study?.menu.contains(e.target)&&!p.provider.contains(e.target)&&!this.drawer.contains(e.target)&&!this.help.contains(e.target))this.close();};
    p.root.addEventListener("pointerdown",this.dismiss);
  }
  close(){
    this.popup?.remove();
    this.p.study?.hide();this.kind=null;this.rev=(this.rev||0)+1;
    this.owner=null;this.drawer.style.removeProperty("left");this.drawer.style.removeProperty("right");
    this.drawer.hidden=true;this.drawer.replaceChildren();
    this.help.setAttribute("aria-expanded","false");
    this.files.setAttribute("aria-expanded","false");this.toc.setAttribute("aria-expanded","false");
  }
  async toggle(kind,force=false){
    const open=force||kind!==this.kind;
    this.close();if(!open)return;
    this.kind=kind;
    const rev=this.rev,p=this.p,D=this.drawer;
    D.hidden=false;D.className="drawer "+kind;
    this.owner=this[kind];this[kind].setAttribute("aria-expanded","true");
    const title=p.add(D,"div","drawerTitle");
    p.add(title,"strong","",({files:"本篇文件与缓存",toc:"文献目录",help:"提醒"})[kind]);
    XiUI.symbol(this.btn(title,"","关闭",()=>this.close(),"close"),"close");
    this.body=p.add(D,"div","drawerBody");
    D.setAttribute("aria-label",title.firstChild.textContent);
    if(kind==="help"){
      this.message=p.add(this.body,"div","notice",p.status.textContent||"正在读取本篇文献…");
      for(const [key,name,how] of [["book","同句对照","单击正文"],["focus","查看原图","单击插图"],["outline","段落操作","右键"],["web","原生菜单","Shift + 右键"]]){
        const row=p.add(this.body,"div","shortcut",name);XiUI.icon(row,key,15);p.add(row,"kbd","",how);
      }
      if(!p.useCodex)XiUI.icon(this.btn(this.body,"登录 DeepSeek","打开网页",()=>{this.close();p.showWeb(true);},"navRow"),"web");
      XiUI.icon(this.btn(this.body,"翻译设置","翻译设置",()=>p.study.open("设置"),"navRow"),"sliders");
      title.lastChild.focus();
    }
    else if(kind==="toc")this.menu();
    else try{
      XiUI.icon(this.body,"spinner");
      const data=await this.inventory();
      if(this.rev===rev)this.showFiles(data);
    }catch(err){if(this.rev===rev)this.body.textContent=displayMessage(err.message);}
  }
  showContext(row,e,selected){
    const p=this.p,a=p.add;
    this.close();this.popup?.remove();
    const popup=this.popup=a(p.main,"div","context");
    popup.setAttribute("role","menu");
    const text=(selected||p.sync.displayElement(row)?.innerText||e.target.textContent).trim();
    const action=(label,fn)=>{
      const b=this.btn(popup,label,label,async()=>{popup.remove();await fn();});
      b.setAttribute("role","menuitem");return b;
    };
    action(selected?"复制选文":"复制本段",()=>Components.classes["@mozilla.org/widget/clipboardhelper;1"].getService(Components.interfaces.nsIClipboardHelper).copyString(text));
    action("写入 Zotero 笔记",()=>this.saveNote(text,row));
    if(row){
      action("临时高亮 PDF 原文段落",()=>p.sync.select(row));
      if(this.canMark(row))action("保存为 PDF 高亮批注…",()=>this.highlight(row));
    }
    const box=p.main.getBoundingClientRect();
    popup.style.left=Math.max(4,Math.min(e.clientX-box.left,p.main.clientWidth-popup.offsetWidth-6))+"px";
    const rect=p.sync.displayElement(row)?.getBoundingClientRect(),h=popup.offsetHeight;
    const below=rect?rect.bottom-box.top+9:e.clientY-box.top+5;
    const above=rect?rect.top-box.top-h-9:e.clientY-box.top-h-5;
    const last=p.main.clientHeight-h-6;
    const y=below<=last?below:above>=6?above:e.clientY-box.top+6;
    popup.style.top=Math.max(6,Math.min(last,y))+"px";
    popup.addEventListener("keydown",ev=>{
      if(ev.key==="Escape")popup.remove();
      if(["ArrowUp","ArrowDown"].includes(ev.key)){
        ev.preventDefault();
        (ev.key==="ArrowDown"?ev.target.nextElementSibling||popup.firstChild:ev.target.previousElementSibling||popup.lastChild).focus();
      }
    });
    if(!e.clientX&&!e.clientY)popup.firstChild.focus({preventScroll:true});
  }
  async saveNote(text,row){
    const p=this.p,item=p.ctx.attachment;
    const n=new Zotero.Item("note");n.libraryID=item.libraryID;
    if(item.parentID)n.parentID=item.parentID;
    const safe=v=>Zotero.Utilities.htmlSpecialChars(String(v));
    n.setNote("<p><strong>"+safe(p.ctx.title||"息")+(row?" · PDF 第 "+(row.b.page+1)+" 页":"")+"</strong></p><p>"+safe(text).replace(/\n/g,"<br>")+"</p>");
    await n.saveTx({skipSelect:true});p.note("已添加 Zotero 笔记");return n;
  }
  canMark(row){
    return row.quality!=="估算"&&["h","p"].includes(row.b.kind)&&!row.b.tail&&row.b.text.length>2;
  }
  async makeHighlight(row){
    const p=this.p,b=row.b;
    if(!this.canMark(row))throw Error("原文位置不确定，请在 PDF 中直接标注。");
    const view=p.sync.viewer.getPageView(b.page),v=view?.viewport;
    if(!v||v.rotation)throw Error("请先显示未旋转的原文页。");
    const data=await p.sync.viewer.pdfDocument.getPageData(Components.utils.cloneInto({pageIndex:b.page},p.sync.pdf));
    const [x,y,x1,y1]=b.box;
    const rects=[];let text="",line=null,first=-1;
    for(const [i,c] of data.chars.entries()){
      const r=c.rect;
      if(!r)continue;
      const [cx,cy]=v.convertToViewportPoint((r[0]+r[2])/2,(r[1]+r[3])/2);
      if(cx<x*v.width||cx>x1*v.width||cy<y*v.height||cy>y1*v.height){line=null;continue;}
      if(first<0)first=i;
      if(!line||r[1]>line[3]||r[3]<line[1]){line=[...r];rects.push(line);}
      else{for(let j=0;j<4;j++)line[j]=(j<2?Math.min:Math.max)(line[j],r[j]);}
      text+=c.u+(c.spaceAfter||c.lineBreakAfter?" ":"");
      if(c.lineBreakAfter)line=null;
    }
    const norm=text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
    if(first<0||!norm.includes(b.text.slice(0,Math.min(10,b.text.length))))throw Error("文字层与解析段落不匹配，请在 PDF 中直接标注。");
    const index=[b.page,first,Math.max(0,Math.floor(data.viewBox[3]-rects[0][3]))].map((n,i)=>String(n).padStart(i===1?6:5,"0")).join("|");
    return {key:Zotero.Utilities.generateObjectKey(),type:"highlight",color:"#ffd400",text:text.trim(),comment:p.original?"":row.el.innerText,
      pageLabel:view.pageLabel||String(b.page+1),sortIndex:index,position:{pageIndex:b.page,rects}};
  }
  async highlight(row){
    const p=this.p,mark=await this.makeHighlight(row);
    if(!Services.prompt.confirm(p.win,"息","在原始 PDF 第 "+(row.b.page+1)+" 页创建 Zotero 高亮并附上本段译文？\n\n"+mark.text.slice(0,240)))return;
    await Zotero.Annotations.saveFromJSON(p.ctx.attachment,mark);
    p.note("已保存 PDF 高亮");
  }
  outline(){
    const p=this.p;
    const headings=Array.from(p.paper.querySelectorAll("h1,h2,h3,h4,h5,h6"));
    this.entries=headings.map((el,i)=>{
      const text=el.textContent.trim().replace(/\s+/g," ");
      const t=text.normalize("NFKC");
      const seq=t.match(/^(\d{1,2}(?:\.\d{1,2}){0,4})(?=[.、: ]|[\u3040-\u9fff])/);
      const level=seq?seq[1].split(".").length:Math.max(1,+el.localName[1]-1);
      const noise=!t||/^(?:\(\s*(?:\d{1,4}|[a-z])\s*\)|【[^】]+】$|\[\d+\]$|(?:key\s*words?|关键词|关键字|キーワード)\b\s*[:：]?$|关键词$|关键字$|キーワード$|check for updates$|更新检查$|(?:图|表|fig(?:ure)?\.?|table)\s*[a-z]?\d)/i.test(t);
      const title=i===0&&!seq&&el.localName==="h1"&&headings.length>1&&!/^(?:摘要|abstract|要旨|概要|绪论|引言|introduction)$/i.test(t);
      return {el,text,level,noise:noise||title,seq:seq?.[1]};
    });
    this.clean=this.entries.filter((x,i,a)=>!x.noise&&(i===0||a[i-1].text!==x.text));
    if(!this.clean.length)this.clean=this.entries;
    this.toc.disabled=!this.entries.length;
    if(this.kind==="toc")this.close();
  }
  menu(){
    const p=this.p,body=this.body;
    const controls=p.add(body,"div","controls");
    const query=p.add(controls,"input");query.placeholder="查找章节";query.type="search";
    const all=this.btn(controls,"全部标题","显示被过滤的原始标题",()=>{this.all=!this.all;render();});
    const list=p.add(body,"div","chapters");
    const resolve=el=>{
      if(!p.study?.sheets)return el;
      const row=p.sync.rows.find(r=>r.el===el);
      return p.study.sheets.querySelector('[data-block="'+row?.b.idx+'"]')||el;
    };
    const render=()=>{
      all.textContent=this.all?"精简目录":"全部标题";
      const chapters=this.all?this.entries:this.clean;
      const term=query.value.trim().toLowerCase();
      const line=p.scroll.getBoundingClientRect().top+p.scroll.clientHeight*.28;
      const cur=chapters.filter(x=>resolve(x.el).getBoundingClientRect().top<=line).at(-1);
      list.replaceChildren();
      let current;
      for(const x of chapters){
        if(!x.text.toLowerCase().includes(term))continue;
        const b=this.btn(list,x.text,x.text,()=>{
          this.close();p.sync.pending=null;p.sync.pause=0;p.sync.echo={};
          p.scroll.scrollTop+=resolve(x.el).getBoundingClientRect().top-p.scroll.getBoundingClientRect().top-15;
          if(!p.study.sheets){p.sync.update();p.sync.follow("tr",true);}
        },"chapter");
        b.style.paddingInlineStart=(10+14*Math.min(4,x.level-1))+"px";
        if(x.level===1)b.classList.add("major");
        if(cur===x){current=b;b.setAttribute("aria-current","location");}
      }
      if(!list.childElementCount)p.add(list,"p","","未找到匹配的章节");
      if(current)list.scrollTop+=current.getBoundingClientRect().top-list.getBoundingClientRect().top-list.clientHeight*.35;
    };
    query.addEventListener("input",render);render();query.focus({preventScroll:true});
  }
  format(n){return n>=1048576?(n/1048576).toFixed(2)+" MiB":n>=1024?(n/1024).toFixed(1)+" KiB":n+" B";}
  context(){
    const p=this.p,{c}=bridge(p.win),ctx=p.ctx;
    if(!ctx||ctx.attachment.id!==p.id||ctx.documentID!==c.storage.documentID(ctx.attachment)||!/^\d+-[A-Z0-9]{8}$/.test(ctx.documentID))throw Error("请先完成文献加载。");
    const root=c.storage.documentDir(ctx.documentID);
    if(root!==PathUtils.join(c.storage.documentsRoot,ctx.documentID))throw Error("文献路径不匹配。");
    return {c,ctx,id:ctx.documentID,root};
  }
  async inventory(){
    const {c,ctx,id,root}=this.context(),rows=[];
    const walk=async(dir,rel="")=>{
      for(const path of await IOUtils.getChildren(dir)){
        const file=Zotero.File.pathToFile(path);
        if(file.isSymlink())continue;
        const st=await IOUtils.stat(path),name=PathUtils.filename(path),key=rel+name;
        if(st.type==="directory")await walk(path,key+"/");
        else if(st.type==="regular")rows.push({path,key,size:st.size});
      }
    };
    if(await IOUtils.exists(root))await walk(root);
    const pdf=[];
    const meta=await c.storage.readJSON(c.storage.path(id,"generated-pdfs.json"),[]);
    for(const r of Array.isArray(meta)?meta:[]){
      for(const [prop,name] of [["translationKey","译文 PDF"],["comparisonKey","对照 PDF"]]){
        const k=r?.[prop];
        if(!/^[A-Z0-9]{8}$/.test(k||"")||k===ctx.attachment.key||pdf.some(x=>x.k===k))continue;
        const a=Zotero.Items.getByLibraryAndKey(ctx.attachment.libraryID,k);
        if(!a||a.deleted||!a.isPDFAttachment()||a.parentID!==ctx.attachment.parentID)continue;
        const path=await a.getFilePathAsync();
        const size=path&&await IOUtils.exists(path)?(await IOUtils.stat(path)).size:null;
        pdf.push({a,k,name,size,path});
      }
    }
    if(ctx.parent?.isRegularItem?.())for(const child of ctx.parent.getAttachments()){
      const a=Zotero.Items.get(child),name=a?.getField("title")||"";
      if(!a||a.deleted||!a.isPDFAttachment()||!name.startsWith("息 · ")||!name.endsWith(" · "+ctx.attachment.key))continue;
      const path=await a.getFilePathAsync(),size=path&&await IOUtils.exists(path)?(await IOUtils.stat(path)).size:null;
      pdf.push({a,k:a.key,name,size,path});
    }
    return {root,rows,pdf};
  }
  async guard(c,ctx){
    if(!c||!ctx||c!==currentCore())throw Error("解析服务已变化，请刷新。");
    const root=c.storage.documentDir(ctx.documentID);
    if(root!==PathUtils.join(c.storage.documentsRoot,c.storage.documentID(ctx.attachment))||ctx.attachment.id!==this.p.id)throw Error("文献已切换。");
    if(Zotero.File.pathToFile(root).isSymlink())throw Error("不清理链接目录。");
    await c.storage.assertDocumentCleanupAllowed(ctx.documentID);
    if(c.parser.active?.has(ctx.documentID))throw Error("文献正在解析，请稍后再试。");
  }
  async trimNew(c,ctx){
    await this.guard(c,ctx);
    return this.trimRaw(c,ctx.documentID,ctx);
  }
  async trimRaw(c,id,ctx){
    const raw=c.storage.path(id,"mineru-result");
    if(!await IOUtils.exists(raw))return false;
    if(Zotero.File.pathToFile(raw).isSymlink())throw Error("不清理链接目录。");
    const doc=await c.storage.getDocumentMeta(id);
    if(doc?.parseProvider!=="mineru"||ctx&&doc.sourceIdentity!==await c.storage.sourceIdentity(ctx.attachment,ctx.filePath))return false;
    for(const name of ["full.cleaned.md","content-list.json","layout.json","image-map.json"]){
      if(!await IOUtils.exists(c.storage.path(id,name)))return false;
    }
    const images=await c.storage.readJSON(c.storage.path(id,"image-map.json"),null);
    const blocks=await c.storage.readJSON(c.storage.path(id,"content-list.json"),null);
    if(!Array.isArray(blocks)||!blocks.length||!Array.isArray(images)||!(await c.storage.readText(c.storage.path(id,"full.cleaned.md"),"")).trim())return false;
    for(const rec of images){
      if(!/^images\/[\w.-]+$/.test(rec.cleanTarget)||!await IOUtils.exists(c.storage.path(id,...rec.cleanTarget.split("/"))))return false;
    }
    await IOUtils.remove(raw,{recursive:true});
    return true;
  }
  confirm(msg){return Services.prompt.confirm(this.p.win,"确认清理",msg);}
  async remove(what){
    const {c,ctx,id,root}=this.context(),p=this.p;
    if(p.busy||this.working)throw Error("请等待当前任务完成。");
    const msg={
      raw:"删除本篇 MinerU 下载包及解压副本？保留原 PDF、整理后的正文、坐标、图片及译文。原始包需重新解析才能获取。",
      index:"删除本篇全部段落索引？译文保留，之后使用标题和段序定位。",
      tr:"删除本篇所有语言的流式译文、续译记录和段落索引？使用同一份数据的插件也会失去这些译文。保留原 PDF、解析结果和排版译文。"
    }[what];
    if(!msg||!this.confirm(msg+(standalone?"":"\n\n"+root)+"\n\n本地文件将直接删除，无法撤销。"))return;
    this.working=true;
    try{
      // Lit's clearTranslation acquires its own exclusive cache lock.
      await this.guard(c,ctx);
      if(what==="tr"){
        const dir=PathUtils.join(root,"translation");
        if(await IOUtils.exists(dir)&&Zotero.File.pathToFile(dir).isSymlink())throw Error("不清理链接目录。");
        await c.storage.clearTranslation(id,"stream");
        if((await IOUtils.getChildren(dir)).length)throw Error("译文文件仍被占用，请稍后重试。");
      }
      await c.withOperation(p.rt,"document",async()=>{
        await this.guard(c,ctx);
        if(what==="raw"){
          if(!await this.trimNew(c,ctx))throw Error("未确认解析文件完整，已保留原始包。");
        }else{
          for(const f of await IOUtils.getChildren(root)){
            if(/^yidu-[0-9a-f]{16}\.json$/.test(PathUtils.filename(f))&&!Zotero.File.pathToFile(f).isSymlink())await IOUtils.remove(f);
          }
        }
      });
      await p.refresh();
      await this.toggle("files",true);
    }finally{this.working=false;}
  }
  async showItem(item){
    const win=Zotero.getMainWindow();
    win.Zotero_Tabs.select("zotero-pane");
    await win.ZoteroPane.selectItem(item.id);
  }
  showFiles(data){
    const {root,rows,pdf}=data,p=this.p,body=this.body,add=p.add;
    body.replaceChildren();
    const action=(parent,label,fn)=>this.btn(parent,label,label,async()=>{
      try{await fn();}catch(e){Services.prompt.alert(p.win,"息",e.message||String(e));}
    },"fileAction");
    const total=a=>a.reduce((s,f)=>s+(f.size||0),0);
    const title=add(body,"div","fileLine");
    add(title,"strong","", "本篇缓存 · "+this.format(total(rows)));
    action(title,"打开目录",async()=>{
      if(!await IOUtils.exists(root))throw Error("本篇尚未生成缓存。");
      Zotero.File.pathToFile(root).launch();
    });
    if(!standalone)add(body,"div","filePath",root);

    action(body,"复制原文 Markdown",()=>{
      if(!p.source)throw Error("请先解析文献");
      Components.classes["@mozilla.org/widget/clipboardhelper;1"].getService(Components.interfaces.nsIClipboardHelper).copyString(p.source);
      p.note("已复制原文 Markdown");
    }).disabled=!p.source;
    let rest=rows;
    for(const [label,rx,which] of [
      ["MinerU 返回包和解压副本",/^mineru-result\//,"raw"],
      ["段落索引",/^yidu-[0-9a-f]{16}\.json$/,"index"],
      ["共享流式译文与续译记录",/^translation\//,"tr"],
      ["图片及图表资源",/^(?:assets|images)\//],
      ["正文、排版及其他文件",/./]
    ]){
      const files=rest.filter(x=>rx.test(x.key));rest=rest.filter(x=>!rx.test(x.key));
      if(!files.length)continue;
      const group=add(body,"div","fileLine");
      const detail=add(group,"details"),sum=add(detail,"summary","",label+" · "+this.format(total(files)));
      sum.title="展开查看文件清单";
      detail.ontoggle=()=>{
        if(!detail.open||detail.childElementCount>1)return;
        for(const f of files.sort((a,b)=>b.size-a.size))add(detail,"div","filePath",f.key+" · "+this.format(f.size));
      };
      if(which)action(group,which==="raw"?"精简":"删除",()=>this.remove(which)).disabled=p.busy;
    }
    add(body,"h4","","译文 PDF 附件 · "+this.format(total(pdf)));
    if(!pdf.length)add(body,"p","hint","暂无导出附件");
    for(const f of pdf){
      const group=add(body,"div","fileLine");
      add(group,"strong","",f.name+" · "+(f.size==null?"未下载":this.format(f.size)));
      action(group,"在库中选中",()=>this.showItem(f.a));
      add(body,"div","filePath",f.path||f.k);
    }
    if(pdf.length)add(body,"p","hint","附件不计入共享缓存。在文献库中选中并核对后可移至回收站。请保留原文 PDF。");
  }
};
