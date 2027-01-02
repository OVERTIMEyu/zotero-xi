var ReaderTools=class {
  constructor(p,main,btn){
    this.p=p;this.btn=btn;this.help=p.help;
    this.toc=btn(main,"目录","查看章节并跳转",()=>this.toggle("toc"),"toolsBtn tocDock");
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
    this.p.edges?.hide();
    this.popup?.remove();
    this.p.study?.hide();this.kind=null;this.rev=(this.rev||0)+1;
    this.tocCleanup?.();this.tocCleanup=null;
    this.owner=null;this.drawer.style.removeProperty("--picker-y");this.drawer.style.removeProperty("left");this.drawer.style.removeProperty("right");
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
      for(const [key,name,how] of [["book","同句对照",({left:"左键",right:"右键",off:"已关闭"})[p.sync.trigger]],["focus","查看原图","单击插图"],["outline","段落操作","右键"],["web","原生菜单","Shift + 右键"]]){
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
  // Capture the range before the context-menu button takes focus.
  selection(row){
    const p=this.p,sel=p.root.getSelection?.()||p.win.getSelection();
    if(!sel?.rangeCount||sel.isCollapsed)return null;
    const range=sel.getRangeAt(0);
    if(!p.scroll.contains(range.commonAncestorContainer))return null;
    const text=sel.toString().trim();
    if(!text)return null;
    const el=row&&p.sync.displayElement(row);
    if(el?.contains(range.commonAncestorContainer))return this.selectionPart(row,el,range)||{text};
    const sheets=p.study.sheets,root=sheets||p.paper;
    if(!root.contains(range.commonAncestorContainer))return {text};
    const rows=!sheets&&new Map(p.sync.rows.map(r=>[r.el,r]));
    const nodes=root.querySelectorAll(sheets?".block > *":":scope > :not(ol,ul), :scope > ol > li, :scope > ul > li");
    const parts=[];
    for(const node of nodes){
      if(!range.intersectsNode(node)||!node.textContent.trim())continue;
      const item=sheets?p.study.links.get(node):rows.get(node);
      if(!item){
        if(node.matches("p,li,h1,h2,h3,h4,h5,h6")&&!node.querySelector("img"))return {text};
        continue;
      }
      if(item.captionBoxes||item.b.equation||!["p","h"].includes(item.b.kind))continue;
      const part=this.selectionPart(item,node,range);
      if(!part)continue;
      if(!this.canMark(item))return {text};
      const last=parts.at(-1);
      // Two DOM paragraphs can already represent a single reconnected
      // sentence. Resolve it once, including any figure between its halves.
      if(item.passage&&item.passage===last?.row.passage){
        if(part.start<last.end)return {text};
        last.end=part.end;last.text+=" "+part.text;
      }else parts.push({...part,row:item});
    }
    if(!parts.length)return {text};
    return {text,full:text,parts,start:parts[0].start,end:parts.at(-1).end,original:p.original};
  }
  selectionPart(row,el,range){
    const p=this.p,{SH}=bridge(p.win),info=SH.textOffsets(el,".katex-mathml",true);
    let start=Infinity,end=0;
    for(const {node,start:offset} of info.nodes){
      if(!range.intersectsNode(node))continue;
      const a=offset+(range.startContainer===node?range.startOffset:0);
      const b=offset+(range.endContainer===node?range.endOffset:node.length);
      if(a<b){start=Math.min(start,a);end=Math.max(end,b);}
    }
    while(start<end&&/\s/.test(info.text[start]))start++;
    while(end>start&&/\s/.test(info.text[end-1]))end--;
    if(start>=end)return null;
    const passage=row.passage&&p.sync.passage(row,el);
    if(row.passage&&!passage)return null;
    const offset=passage?.offset||0;
    return {text:info.text.slice(start,end),start:start+offset,end:end+offset,full:info.text,
      sentences:passage?.text||info.sentenceText,original:p.original};
  }
  async previewSelection(row,selected){
    const p=this.p,sync=p.sync;
    sync.clear();
    if(row.captionBoxes||row.quality==="公式")return sync.select(row);
    if(!this.canMark(row)||!selected.full)return;
    const rev=sync.seq;
    try{
      const mark=await this.makeHighlight(row,selected);
      if(p.dead||p.hidden||rev!==sync.seq)return;
      const {pageIndex,rects,nextPageRects}=mark.position;
      for(const [offset,boxes] of [rects,nextPageRects].entries()){
        if(!boxes)continue;
        const view=sync.viewer.getPageView(pageIndex+offset),v=view?.viewport;
        if(!v||!view.div)continue;
        for(const rect of boxes){
          // Pass numbers, not a privileged array, across the PDF.js boundary.
          const [x,y]=v.convertToViewportPoint(rect[0],rect[1]);
          const [r,b]=v.convertToViewportPoint(rect[2],rect[3]);
          const m=elem(view.div.ownerDocument,"div");
          m.style.cssText="position:absolute;pointer-events:none;z-index:14;border-radius:2px";
          Object.assign(m.style,{background:sync.tint,left:100*Math.min(x,r)/v.width+"%",top:100*Math.min(y,b)/v.height+"%",
            width:100*Math.abs(r-x)/v.width+"%",height:100*Math.abs(b-y)/v.height+"%"});
          view.div.append(m);sync.marks.push(m);
        }
      }
      sync.clearTimer=p.win.setTimeout(()=>sync.clear(),2850);
    }catch(e){if(rev===sync.seq&&!p.dead)p.note(e.message);}
  }
  showContext(row,e,selected){
    const p=this.p,a=p.add;
    this.close();this.popup?.remove();
    const popup=this.popup=a(p.main,"div","context");
    popup.setAttribute("role","menu");
    const text=(selected?.text||p.sync.displayElement(row)?.innerText||e.target.textContent).trim();
    const action=(label,fn)=>{
      const b=this.btn(popup,label,label,async()=>{popup.remove();await fn();});
      b.setAttribute("role","menuitem");return b;
    };
    action(selected?"复制选文":"复制本段",()=>Components.classes["@mozilla.org/widget/clipboardhelper;1"].getService(Components.interfaces.nsIClipboardHelper).copyString(text));
    action("写入 Zotero 笔记",()=>this.saveNote(text,row));
    if(row){
      if(selected?.parts)action("临时高亮对应原文",()=>this.previewSelection(row,selected));
      else action("临时高亮 PDF 原文段落",()=>p.sync.select(row));
      if(this.canMark(row)){
        if(selected?.full)action(selected.original?"高亮选中原文…":"高亮对应原句并附选文…",()=>this.highlight(row,selected));
        if(!selected?.parts)action(selected?"高亮整段原文…":"保存为 PDF 高亮批注…",()=>this.highlight(row));
      }
    }
    if(selected&&!selected.full)p.note("部分文字无法定位，请缩小选区");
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
    // The selected sentence may occupy just one page of a longer paragraph.
    return (row.passage||[row]).every(r=>r.quality!=="估算"&&!r.b.equation&&["h","p"].includes(r.b.kind)&&r.b.text.length>2);
  }
  selectionSpan(raw,selected){
    const {start,end,full,sentences,original}=selected;
    const fail=()=>{throw Error("选文与原句无法可靠对应，请在原文中选择，或使用整段高亮。");};
    if(!full||start>=end)fail();
    if(!original){
      const pairs=bridge(this.p.win).SH.pairs(raw,sentences);
      const hits=pairs.filter(pair=>pair.start<end&&pair.end>start);
      if(!hits.length||hits.some(pair=>pair.region))fail();
      return [hits[0].sourceStart,hits.at(-1).sourceEnd];
    }
    // Ignore soft whitespace and hyphenation while keeping the PDF offsets.
    const normalized=str=>str.normalize("NFKC").replace(/[\s\u00ad‐-]/g,"").toLowerCase();
    const letters=[],at=[];
    for(let i=0;i<raw.length;i++){
      const part=normalized(raw[i]);
      if(part){letters.push(part);for(let j=0;j<part.length;j++)at.push(i);}
    }
    const pdf=letters.join(""),all=normalized(full),needle=normalized(full.slice(start,end));
    if(!needle)fail();
    const base=pdf.indexOf(all);
    let pos=pdf.indexOf(needle);
    if(base>=0&&base===pdf.lastIndexOf(all))pos=base+normalized(full.slice(0,start)).length;
    else if(pos<0||pos!==pdf.lastIndexOf(needle))fail();
    if(!pdf.startsWith(needle,pos))fail();
    return [at[pos],at[pos+needle.length-1]+1];
  }
  matchesRegion(region,norm){
    if(!norm)return false;
    const src=region.text||"";
    if(norm.includes(src.slice(0,10)))return true;
    // Inline TeX or OCR may change the first word after "where". Verify
    // ordered runs across the same box, never search a neighbouring box.
    const length=Math.max(norm.length,src.length);
    if(!region.prose||length>12000||Math.min(norm.length,src.length)<36)return false;
    let at=0,matched=0;
    for(let i=0;i+10<=src.length;){
      const k=norm.indexOf(src.slice(i,i+10),at);
      if(k<0){i++;continue;}
      let n=10;
      while(i+n<src.length&&src[i+n]===norm[k+n])n++;
      matched+=n;i+=n;at=k+n;
    }
    return matched>=32&&matched>=length*.6;
  }
  async pdfRanges(row,selected){
    const pages=new Map();
    if(!selected?.parts)return this.paragraphRanges(row,selected,pages);
    const ranges=[];
    for(const part of selected.parts){
      // Whole paragraphs need no sentence pairing, even if the translator
      // split or joined sentences. Share the page data for the entire drag.
      const whole=part.start===0&&part.end===part.sentences.length;
      const pieces=await this.paragraphRanges(part.row,whole?null:part,pages);
      for(const piece of pieces){
        const last=ranges.at(-1);
        if(last&&piece.pageIndex===last.pageIndex){
          if(piece.anchorOffset<last.headOffset)throw Error("原文段落重叠，无法可靠定位");
          if(piece.anchorOffset!==last.headOffset||last.fragments){
            last.fragments??=[{pageIndex:last.pageIndex,anchorOffset:last.anchorOffset,text:last.text}];
            last.fragments.push({pageIndex:piece.pageIndex,anchorOffset:piece.anchorOffset,text:piece.text});
          }
          last.position.rects.push(...piece.position.rects);
          last.headOffset=piece.headOffset;
          last.text+=" "+piece.text;
        }else{
          if(last&&(ranges.length>=2||piece.pageIndex!==last.pageIndex+1))
            throw Error("原文选区仅支持同页或相邻两页，请分段选择。");
          delete piece.anchor;delete piece.head;
          ranges.push(piece);
        }
      }
    }
    if(!ranges.length)throw Error("没有可定位的原文");
    ranges[0].anchor=true;ranges.at(-1).head=true;
    return ranges;
  }
  async paragraphRanges(row,selected,pages){
    const p=this.p,viewer=p.sync.viewer;
    if(!this.canMark(row))throw Error("原文位置不确定，请在 PDF 中直接标注。");
    const chars=[];let raw="";
    for(const part of row.passage||[row]){
      for(const region of [part.b,part.b.tail].filter(Boolean)){
        const page=region.page;
        if(!pages.has(page)){
          const view=viewer.getPageView(page),v=view?.viewport;
          if(!v||v.rotation)throw Error("请先显示未旋转的原文页。");
          const data=await viewer.pdfDocument.getPageData(Components.utils.cloneInto({pageIndex:page},p.sync.pdf));
          pages.set(page,{view,v,data});
        }
        const {v,data}=pages.get(page);
        const [x,y,x1,y1]=region.box;
        const from=raw.length;
        for(const [i,c] of data.chars.entries()){
          const r=c.rect;
          if(!r||!c.u)continue;
          const [cx,cy]=v.convertToViewportPoint((r[0]+r[2])/2,(r[1]+r[3])/2);
          if(cx<x*v.width||cx>x1*v.width||cy<y*v.height||cy>y1*v.height)continue;
          chars.push({page,i,r,at:raw.length,lineEnd:c.lineBreakAfter});
          raw+=c.u+(c.spaceAfter||c.lineBreakAfter?" ":"");
        }
        const norm=raw.slice(from).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
        if(!this.matchesRegion(region,norm))throw Error("文字层与解析段落不匹配，请在 PDF 中直接标注。");
        chars.at(-1).lineEnd=true;
        if(!raw.endsWith(" "))raw+=" ";
      }
    }
    let [start,end]=selected?this.selectionSpan(raw,selected):[0,raw.length];
    // Anchor the annotation on the first selected glyph, even when the
    // paragraph began on an earlier page. PDF rectangles are page-local.
    const text=raw.slice(start,end).trim();
    while(start<end&&/\s/.test(raw[start]))start++;
    while(end>start&&/\s/.test(raw[end-1]))end--;
    const ranges=[];
    let range,line=null,prev=-2;
    for(const {page,i,r,at,lineEnd} of chars){
      if(at<start||at>=end)continue;
      if(range?.pageIndex!==page){
        if(range&&(ranges.length===2||page!==range.pageIndex+1))throw Error("只能选择同页或相邻两页的原文，请分段选择。");
        if(range)range.text=raw.slice(start,at).trim();
        const top=Math.max(0,Math.floor(pages.get(page).data.viewBox[3]-r[3]));
        const sortIndex=[page,i,top].map((n,k)=>String(n).padStart(k===1?6:5,"0")).join("|");
        range={pageIndex:page,position:{pageIndex:page,rects:[]},anchorOffset:i,sortIndex,text:raw.slice(at,end).trim()};
        ranges.push(range);line=null;
      }
      if(!line||i!==prev+1||r[1]>line[3]||r[3]<line[1]){line=[...r];range.position.rects.push(line);}
      else for(let j=0;j<4;j++)line[j]=(j<2?Math.min:Math.max)(line[j],r[j]);
      range.headOffset=i+1;
      prev=i;if(lineEnd)line=null;
    }
    if(!text||!ranges.length)throw Error("选文没有可用的 PDF 坐标");
    ranges[0].anchor=true;ranges.at(-1).head=true;
    return ranges;
  }
  async makeHighlight(row,selected){
    const p=this.p,ranges=await this.pdfRanges(row,selected);
    const translated=selected?.parts?.map(part=>part.text).join("\n\n")||selected?.text;
    const {position,pageIndex,sortIndex}=ranges[0],view=p.sync.viewer.getPageView(pageIndex);
    if(ranges[1])position.nextPageRects=ranges[1].position.rects;
    return {key:Zotero.Utilities.generateObjectKey(),type:"highlight",color:"#ffd400",text:ranges.map(r=>r.text).join(" "),comment:(selected?.original??p.original)?"":translated||(row.passage||[row]).map(r=>r.el.innerText).join(" "),
      pageLabel:view.pageLabel||String(pageIndex+1),sortIndex,position};
  }
  async highlight(row,selected){
    const p=this.p,item=p.ctx.attachment,mark=await this.makeHighlight(row,selected);
    if(p.dead||item.id!==p.ctx.attachment.id)return;
    const first=mark.position.pageIndex+1;
    const span=mark.position.nextPageRects?first+"–"+(first+1):String(first);
    if(!Services.prompt.confirm(p.win,"息","在原始 PDF 第 "+span+" 页创建高亮"+(mark.comment?selected?"并附上选中的译文":"并附上本段译文":"")+"？\n\n"+mark.text.slice(0,360)))return;
    await Zotero.Annotations.saveFromJSON(item,mark);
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
    const scope=XiUI.group(p,body,"目录范围");
    let mode=this.all?"all":"clean";
    for(const [id,label] of [["clean","精简目录"],["all","全部标题"]]){
      const b=this.btn(scope,label,label,()=>{mode=id;this.all=id==="all";render();});
      b.dataset.scope=id;
    }
    const controls=p.add(body,"div","controls");
    XiUI.icon(controls,"search",16);
    const query=p.add(controls,"input");query.placeholder="搜索章节或编号";query.type="text";query.setAttribute("role","searchbox");
    query.setAttribute("aria-label",query.placeholder);
    const clear=XiUI.symbol(this.btn(controls,"","清空搜索",()=>{query.value="";render();query.focus();}),"close");
    const meta=p.add(body,"div","tocMeta"),summary=p.add(meta,"span");
    summary.setAttribute("role","status");p.add(meta,"span","","PDF 页");
    const list=p.add(body,"nav","chapters");list.setAttribute("aria-label","章节与页码");
    const mapped=new Map();
    for(const row of p.sync.rows)if(!mapped.has(row.el))mapped.set(row.el,row.b);
    const pages=p.study.sheets;
    const target=x=>{
      if(!pages)return x.el;
      const b=mapped.get(x.el);
      if(!b)return null;
      return pages.querySelector('[data-block="'+b.idx+'"]')||pages.querySelector('[data-page="'+b.page+'"]');
    };
    const normal=text=>text.normalize("NFKC").toLowerCase().replace(/\s+/g,"");
    let rows=[],current,frame;
    // Only the current row samples the scrollport. Page scrolling repaints its
    // source automatically; move the lens when the list itself scrolls.
    const lens=()=>{
      const button=current?.button;
      if(!button?.isConnected||p.main.dataset.material!=="glass"||!p.main.classList.contains("liveGlass"))return;
      const view=p.scroll.getBoundingClientRect(),r=button.getBoundingClientRect();
      button.style.setProperty("--lens",(view.left-r.left-1)+"px "+(view.top-r.top-1)+"px");
    };
    const resize=new p.win.ResizeObserver(lens);
    this.tocMaterial=()=>{
      resize.disconnect();
      this.drawer.removeEventListener("animationend",lens);
      list.removeEventListener("scroll",lens);
      if(p.main.dataset.material!=="glass"||!p.main.classList.contains("liveGlass"))return;
      resize.observe(list);resize.observe(p.scroll);
      list.addEventListener("scroll",lens,{passive:true});
      this.drawer.addEventListener("animationend",lens);
    };
    this.tocMaterial();
    const track=(reveal=false)=>{
      if(!list.isConnected)return;
      const rect=p.scroll.getBoundingClientRect();
      const line=rect.top+Math.max(p.readInset+16,rect.height*.28);
      let active=null;
      for(const item of rows){
        if(!item.el?.getClientRects().length)continue;
        if(item.el.getBoundingClientRect().top>line)break;
        active=item;
      }
      const changed=current!==active;
      if(changed){
        current?.button?.removeAttribute("aria-current");
        current=active;
        current?.button?.setAttribute("aria-current","location");
      }
      if(reveal&&current?.button&&!query.value)
        list.scrollTop+=current.button.getBoundingClientRect().top-list.getBoundingClientRect().top-list.clientHeight*.32;
      if(changed||reveal)lens();
    };
    // Use the rendered title, so search marks, font changes and narrow panels all reflow correctly.
    const titles=new p.win.ResizeObserver(entries=>{
      for(const {target,contentRect} of entries){
        const line=parseFloat(p.win.getComputedStyle(target).lineHeight);
        target.closest(".chapter")?.classList.toggle("multiline",contentRect.height>line*1.5);
      }
    });
    const render=()=>{
      titles.disconnect();
      const chapters=this.all?this.entries:this.clean;
      for(const b of scope.children)b.setAttribute("aria-pressed",String(b.dataset.scope===mode));
      const term=normal(query.value);clear.hidden=!query.value;
      list.replaceChildren();list.scrollTop=0;
      rows=chapters.map(x=>({x,el:target(x)}));
      let count=0;
      for(const item of rows){
        const {x,el}=item;
        if(!normal(x.text).includes(term))continue;
        const page=mapped.get(x.el)?.page;
        const label=Number.isInteger(page)?String(page+1):"";
        const b=item.button=this.btn(list,"",x.text+(label?"，PDF 第 "+label+" 页":""),()=>{
          const dest=target(x);
          if(!dest){p.note("排版中未找到该章节，请切换到流式阅读");return;}
          const keyboard=b.matches(":focus-visible");
          this.close();p.sync.stopMotion();p.sync.pending=null;p.sync.pause=0;p.sync.echo={};
          p.scroll.scrollTop+=dest.getBoundingClientRect().top-p.scroll.getBoundingClientRect().top-p.readInset-12;
          if(!pages){p.sync.update();p.sync.follow("tr",true);}
          else p.study.layoutFollow("tr",true);
          if(keyboard)p.scroll.focus({preventScroll:true});
        },"chapter");
        b.style.setProperty("--level",Math.min(3,x.level-1));
        if(x.level===1)b.classList.add("major");
        const words=p.add(b,"span","tocWords");
        if(x.seq&&x.text.startsWith(x.seq)){
          p.add(words,"span","tocIndex",x.seq);
          p.add(words,"span","",x.text.slice(x.seq.length).replace(/^[.、:：\s]+/,""));
        }else p.add(words,"span","",x.text);
        if(term){
          const node=words.lastElementChild,txt=node.textContent;
          const raw=query.value.trim(),pos=txt.toLowerCase().indexOf(raw.toLowerCase());
          if(pos>=0){
            node.textContent=txt.slice(0,pos);
            p.add(node,"mark","",txt.slice(pos,pos+raw.length));
            node.append(txt.slice(pos+raw.length));
          }
        }
        titles.observe(words.lastElementChild);
        p.add(b,"span","tocPage",label);
        count++;
      }
      summary.textContent=term?count+" 个匹配结果":count+" 个标题";
      if(!count){
        p.add(list,"p","tocNone","没有匹配的章节");
        this.btn(list,"清空搜索","清空搜索",()=>clear.click(),"tocReset");
      }
      track(true);
    };
    query.addEventListener("input",render);
    query.addEventListener("keydown",e=>{
      if(e.isComposing)return;
      if(e.key==="Escape"&&query.value){e.stopPropagation();e.preventDefault();clear.click();}
      if(e.key==="Enter"||e.key==="ArrowDown"){
        e.preventDefault();e.stopPropagation();
        const b=list.querySelector(".chapter");
        if(e.key==="Enter")b?.click();else b?.focus();
      }
    });
    const scroll=()=>{
      if(frame)return;
      frame=p.win.requestAnimationFrame(()=>{frame=0;track();});
    };
    p.scroll.addEventListener("scroll",scroll);
    this.tocCleanup=()=>{
      this.tocMaterial=null;
      titles.disconnect();resize.disconnect();
      this.drawer.removeEventListener("animationend",lens);
      list.removeEventListener("scroll",lens);
      p.scroll.removeEventListener("scroll",scroll);
      if(frame)p.win.cancelAnimationFrame(frame);
    };
    render();query.focus({preventScroll:true});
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
  copySourceFile(root){
    const p=this.p;
    if(!p.source||this.context().root!==root)throw Error("文献已变化，请重新打开文件面板。");
    const file=Zotero.File.pathToFile(PathUtils.join(root,"full.cleaned.md"));
    if(!file.exists()||file.isSymlink()||!file.isFile()||!file.fileSize)throw Error("找不到原文 MD 文件，请刷新后重试。");
    // Native file reference (CF_HDROP on Windows). Do not read the entire
    // Markdown, create a temporary copy, or offer text as a paste fallback.
    const {classes:Cc,interfaces:Ci}=Components;
    const transfer=Cc["@mozilla.org/widget/transferable;1"].createInstance(Ci.nsITransferable);
    transfer.init(null);
    const flavor="application/x-moz-file";
    transfer.addDataFlavor(flavor);
    transfer.setTransferData(flavor,file);
    const clipboard=Cc["@mozilla.org/widget/clipboard;1"].getService(Ci.nsIClipboard);
    clipboard.setData(transfer,null,Ci.nsIClipboard.kGlobalClipboard);
    p.note("已复制原文 MD 文件 · 可粘贴到文件夹或支持附件的输入框");
  }
  showFiles(data){
    const {root,rows,pdf}=data,p=this.p,body=this.body,add=p.add;
    body.replaceChildren();
    const action=(parent,label,fn)=>this.btn(parent,label,label,async()=>{
      try{await fn();}catch(e){Services.prompt.alert(p.win,"息",e.message||String(e));}
    },label==="删除"?"fileAction danger":"fileAction");
    const total=a=>a.reduce((s,f)=>s+(f.size||0),0);
    const title=add(body,"div","fileLine");
    add(title,"strong","", "本篇缓存 · "+this.format(total(rows)));
    action(title,"打开目录",async()=>{
      if(!await IOUtils.exists(root))throw Error("本篇尚未生成缓存。");
      Zotero.File.pathToFile(root).launch();
    });
    if(!standalone)add(body,"div","filePath",root);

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
    const md=rows.find(f=>f.key==="full.cleaned.md"&&f.size>0);
    const bar=add(this.drawer,"div","fileFooter");
    add(bar,"span","",md&&p.source?"原文 · "+this.format(md.size):"暂无原文文件");
    const copy=action(bar,"复制原文 MD 文件",()=>this.copySourceFile(root));
    copy.disabled=!md||!p.source;
    copy.title="复制 full.cleaned.md 文件，不包含图片文件夹";
    copy.classList.add("primary");
  }
};
