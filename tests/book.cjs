// Run after 构建.py. Exercise the exact modules shipped in the two XPIs.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path"),fs=require("node:fs"),vm=require("node:vm");
const {execFileSync}=require("node:child_process");
const root=path.join(__dirname,"..");
const {version}=JSON.parse(fs.readFileSync(path.join(root,"插件/manifest.json"),"utf8"));
test("双栏高亮只响应选定按键，保留选文菜单和 PDF 原生操作",()=>{
  const prefs=new Map();
  const ctx={Zotero:{Prefs:{get:k=>prefs.get(k),set:(k,v)=>prefs.set(k,v)}}};
  vm.runInNewContext(fs.readFileSync(path.join(root,"插件/联动.js"),"utf8"),ctx);
  const {Link}=ctx.YD;
  Link.prototype.theme=Link.prototype.open=()=>{};
  const events=()=>({addEventListener(type,fn){this[type]=fn;}});
  const scroll=events(),container=events(),paper=events();
  const win={setInterval(){},clearTimeout(){},getSelection:()=>({isCollapsed:true}),ResizeObserver:class{observe(){}}};
  const view={_iframeWindow:{PDFViewerApplication:{pdfViewer:{}},document:{getElementById:()=>container}}};
  let hits=0,menus=0,previews=0,selected=null;
  const tools={selection:()=>selected,previewSelection:()=>previews++,showContext:()=>menus++};
  const p={win,scroll,paper,study:{},tools,reader:{_internalReader:{_primaryView:view}}};
  const link=new Link(p,()=>({setAttribute(){},removeAttribute(){}}));
  const page={dataset:{pageNumber:1},getBoundingClientRect:()=>({left:0,top:0,width:20,height:20})};
  const target={closest:q=>q===".page"?page:null,contains:el=>el===target};
  link.rows=[{el:target,b:{page:0,kind:"p",box:[0,0,1,1]}}];
  link.sentence=async()=>{hits++};
  function fire(surface,type,shiftKey=false){
    let stopped=false;
    surface[type]({type,detail:1,button:type==="click"?0:2,target,clientX:1,clientY:1,shiftKey,
      preventDefault(){stopped=true},stopPropagation(){}});
    return stopped;
  }
  for(const mode of ["left","right","off"]){
    link.trigger=mode;
    assert.equal(link.trigger,mode);
    for(const surface of [scroll,container]){
      hits=0;
      fire(surface,"click");
      assert.equal(hits,Number(mode==="left"));
      assert.equal(fire(surface,"contextmenu"),surface===scroll||mode==="right");
      assert.equal(fire(surface,"contextmenu",true),false);
      assert.equal(hits,Number(mode!=="off"));
    }
  }
  assert.equal(menus,3);
  link.trigger="right";
  view._selectionRanges=[{}];
  assert.equal(fire(container,"contextmenu"),false);
  selected={text:"示例"};fire(scroll,"contextmenu");
  assert.equal(previews,1);assert.equal(menus,4);assert.equal(hits,0);
});
test("原生选区独立开关，忽略迟到结果并保留手动选区",async()=>{
  const prefs=new Map(),ctx={Zotero:{Prefs:{get:k=>prefs.get(k),set:(k,v)=>prefs.set(k,v)}},
    Components:{utils:{cloneInto:v=>structuredClone(v)}}};
  vm.runInNewContext(fs.readFileSync(path.join(root,"插件/联动.js"),"utf8"),ctx);
  const link=Object.create(ctx.YD.Link.prototype);
  const node={nodeType:1},sel={rangeCount:1,getRangeAt:()=>({commonAncestorContainer:node})};
  const el={contains:n=>n===node};
  let release,reads=0,draws=0;
  const tools={selection:()=>({full:"甲。乙。",start:0,end:1,text:"甲"}),canMark:()=>true,
    pdfRanges:()=>++reads===1?new Promise(r=>release=r):[{text:"A.",position:{pageIndex:2},anchorOffset:8,headOffset:10}]};
  const view={_selectionRanges:[],_setSelectionRanges(a){
    // An empty extension array is inaccessible to the Zotero reader.
    if(a&&!a.length)throw Error("permission denied");
    this._selectionRanges=a||[];
  },_render(){draws++}};
  Object.assign(link,{view,rows:[{el}],w:{clearTimeout(){}},p:{root:{getSelection:()=>sel},study:{},scroll:el,tools}});
  await link.selectNative();
  assert.equal(reads,0);
  link.trigger="off";link.nativeEnabled=true;
  const pending=link.selectNative();
  await link.selectNative();release([{text:"stale"}]);await pending;
  assert.equal(view._selectionRanges[0].text,"A.");
  assert.equal(draws,1);
  view._selectionRanges=structuredClone(view._selectionRanges);
  link.nativeEnabled=false;
  assert.equal(view._selectionRanges.length,0);
  link.nativeEnabled=true;
  await link.selectNative();
  const manual=view._selectionRanges=[{text:"manual",position:{pageIndex:2},anchorOffset:12,headOffset:14}];
  link.clearNative();
  assert.equal(view._selectionRanges,manual);
  reads=0;
  const cancelled=link.selectNative();
  link.nativeEnabled=false;
  release([{text:"cancelled"}]);await cancelled;
  assert.equal(view._selectionRanges,manual);
  assert.equal(link.trigger,"off");
});
test("仅对已通知的同步选区发送一次空选区事件，保留用户手动选文",()=>{
  const ctx={Zotero:{debug:msg=>assert.fail(msg)}};
  vm.runInNewContext(fs.readFileSync(path.join(root,"插件/联动.js"),"utf8"),ctx);
  const link=Object.create(ctx.YD.Link.prototype);
  const view={clearSelection(){this._selectionRanges=[];},_render(){}};
  const releases=[];
  Object.assign(link,{view,container:{},pdf:{getSelection:()=>({isCollapsed:true})},
    notifyPDFSelection(target){assert.equal(view._selectionRanges.length,0);releases.push(target);}});
  function mirror(notified){
    const ranges=view._selectionRanges=[{position:{pageIndex:0},anchorOffset:2,headOffset:8}];
    link.nativeSelection={view,ranges,notified};
  }
  mirror(true);link.clearNative();link.clearNative();
  assert.deepEqual(releases,[link.container]);
  mirror(false);link.clearNative();
  mirror(true);view._selectionRanges=[{position:{pageIndex:0},anchorOffset:2,headOffset:15}];
  link.clearNative();
  assert.equal(releases.length,1);
  assert.equal(view._selectionRanges[0].headOffset,15);
});
test("复制原文只交给剪贴板一个 MD 文件，缓存失效时不覆盖剪贴板",()=>{
  const writes=[],types=[];
  const file={exists:()=>true,isFile:()=>true,isSymlink:()=>false,fileSize:500};
  const transfer={init:()=>{},addDataFlavor:t=>types.push(t),setTransferData:(t,data)=>{transfer.payload=[t,data];}};
  const clipboard={setData:(...args)=>writes.push(args)};
  const ctx={Zotero:{File:{pathToFile:p=>{assert.equal(p,"cache/full.cleaned.md");return file;}}},
    PathUtils:{join:path.posix.join},Components:{interfaces:{nsIClipboard:{kGlobalClipboard:1}},classes:{
      "@mozilla.org/widget/transferable;1":{createInstance:()=>transfer},
      "@mozilla.org/widget/clipboard;1":{getService:()=>clipboard}
    }}};
  vm.runInNewContext(fs.readFileSync(path.join(root,"插件/阅读工具.js"),"utf8"),ctx);
  const tools=Object.create(ctx.ReaderTools.prototype);
  tools.context=()=>({root:"cache"});
  tools.p={source:"paper text",note(){}};
  tools.copySourceFile("cache");
  assert.deepEqual(types,["application/x-moz-file"]);
  assert.deepEqual(transfer.payload,["application/x-moz-file",file]);
  assert.deepEqual(writes,[[transfer,null,1]]);
  assert.throws(()=>tools.copySourceFile("other"),/文献已变化/);
  file.isSymlink=()=>true;
  assert.throws(()=>tools.copySourceFile("cache"),/找不到/);
  file.exists=()=>false;
  assert.throws(()=>tools.copySourceFile("cache"),/找不到/);
  assert.equal(writes.length,1);
});
for(const edition of ["独立版","依赖版"]){
  const file=path.join(root,"安装包","息-轻量测试-"+edition+"-v"+version+".xpi");
  const options={skip:!fs.existsSync(file)&&"请先运行构建脚本"};
  function modules(){
    const code=execFileSync("python",["-c",[
      "import sys,zipfile",
      "z=zipfile.ZipFile(sys.argv[1])",
      "sys.stdout.buffer.write(z.read('book/sentence-highlight.js')+b'\\n'+z.read('书页.js')+b'\\n'+z.read('阅读工具.js')+b'\\n'+z.read('联动.js'))"
    ].join("\n"),file],{encoding:"utf8"});
    const ctx={LitMTrans:{},Zotero:{debug:msg=>assert.fail(msg)}};
    vm.runInNewContext(code,ctx);
    return ctx;
  }
  test(edition+" · 续文框保留位置且不挤占下一段",options,()=>{
    const {YD}=modules();
    const first=[50,750,480,900],last=[520,200,950,220],next=[520,220,950,290];
    const paragraph=(bbox,text)=>({type:"paragraph",bbox,content:{paragraph_content:text?[{content:text}]:[]}});
    const a=paragraph(first,"A paragraph runs across columns and ends further on.");
    const tail=paragraph(last,""),second=paragraph(next,"In the vertical direction, the plate moves.");
    const layout=(cross=false)=>({type:"text",bbox:first,lines:[
      {bbox:first,spans:[{}]},{bbox:last,spans:[{cross_page:cross}]}]});
    const empty={type:"text",bbox:last,lines_deleted:true,lines:[]};
    const page=(...blocks)=>({page_size:[1000,1000],para_blocks:blocks});
    const blocks=YD.flatten([[a,tail,second]]);
    YD.bindLayout(blocks,[page(layout(),empty)]);
    assert.equal(blocks[0].tail,blocks[1]);
    assert.equal(blocks[1].continuedFrom,0);
    const els=["上段跨过栏线，在右侧结束。","在垂直方向上，平板移动。"].map(textContent=>({textContent,localName:"p",querySelector:()=>null}));
    const rows=YD.align({blocks,paper:{querySelectorAll:()=>els}});
    assert.deepEqual(Array.from(rows,r=>r.b.idx),[0,2]);
    const fig={type:"image",bbox:[50,20,950,180]};
    const multi=YD.flatten([[a],[fig,fig,tail,second]]);
    YD.bindLayout(multi,[page(layout()),page(empty)]);
    assert.equal(multi[0].tail,undefined);
    YD.bindLayout(multi,[page(layout(true)),page(empty)]);
    assert.equal(multi[0].tail,multi[3]);
    assert.equal(multi[0].tail.page,1);
  });
  test(edition+" · 图表隔开的半句使用相邻上下文",options,async()=>{
    const ctx=modules(),{YD}=ctx;
    const a="The measured force depends on the radius",b="R, while the load stays fixed.";
    const first=a+"\n\n![IMAGE_001](images/1.jpg)\nFig. 1. Tool.\n\n",second=b+"\n\nNext paragraph.";
    const book=new YD.LinkBook({source:first+second});
    const chunk=s=>"===== BEGIN SOURCE CHUNK TO TRANSLATE =====\n"+s+"\n===== END SOURCE CHUNK TO TRANSLATE =====";
    const make=flag=>{
      ctx.Zotero.Prefs={get:()=>flag};
      const llm={getSettings:()=>({customTranslationInstruction:"Keep terminology."}),complete:messages=>({text:messages[0].content})};
      return book.web({pipeline:{translation:{llm}}}).translation.llm;
    };
    const send=async(llm,s)=>(await llm.complete([{role:"user",content:chunk(s)}],{purpose:"translation"})).text;
    const off=make(false);
    assert.equal(await send(off,first),chunk(first));
    const on=make(true);
    assert.ok(on.getSettings().customTranslationInstruction.startsWith("Keep terminology."));
    assert.ok((await send(on,first)).includes("Following prose: "+b));
    assert.ok((await send(on,second)).includes("Preceding prose: "+a+"\n"));
    assert.ok((await send(on,second)).endsWith(chunk(second)));
    const other=new YD.LinkBook({source:a+".\n\n"+second});
    assert.equal(other.withContext(chunk(second)),chunk(second));
    const para=(text,x)=>({type:"paragraph",content:{paragraph_content:[{content:text}]},bbox:[x,150,x+400,500]});
    const left=para(a,55),right=para(b,510),media={type:"table",bbox:[50,510,950,900]};
    const link=(...items)=>YD.continuations(YD.flatten([items])).get(0);
    assert.equal(link(left,media,right).idx,2);
    assert.equal(link(para(a+".",55),media,right),undefined);
    assert.equal(link(left,{...media,type:"title"},right),undefined);
    const src=YD.flatten([[left,media,right]]);
    const rows=[0,2].map((idx,i)=>({kind:"p",i,el:{localName:"p",textContent:"译文",querySelector:()=>null},text:"译文",quality:"文本",b:src[idx]}));
    YD.reconnect(src,rows,false);
    assert.equal(rows[1].passage[0],rows[0]);
    // A table at the top of the next column remains the scroll destination.
    const empty={...right,content:{paragraph_content:[]}};
    const table=YD.flatten([[left,media,empty]]);
    const single={...rows[0],passage:null,b:table[0]};
    YD.reconnect(table,[single],false);
    assert.equal(single.b.tail.idx,2);
    assert.equal(single.split,undefined);
  });
  test(edition+" · 选中文字映射到原始 PDF",options,()=>{
    const ctx=modules();
    ctx.bridge=()=>({SH:ctx.LitMTrans.SentenceHighlight});
    const tools=Object.create(ctx.ReaderTools.prototype);
    tools.p={};
    function match(raw,full,needle,original=false){
      const start=full.lastIndexOf(needle),end=start+needle.length;
      return raw.slice(...tools.selectionSpan(raw,{original,full,start,end,sentences:full}));
    }
    const formula={prose:true,text:"wheretauresistheresidualshearstressandtheotherparametersremainconstant"};
    assert.equal(tools.matchesRegion(formula,"whereτresistheresidualshearstressandtheotherparametersremainconstant"),true);
    assert.equal(tools.matchesRegion(formula,"whereτresistheresidualshearstressbutthisisacompletelydifferentparagraph"),false);
    assert.equal(tools.matchesRegion(formula,"theotherparametersremainconstantandwhereτresistheresidualshearstress"),false);
    const repeated="High load. Low load.";
    assert.deepEqual(Array.from(tools.selectionSpan(repeated,{original:true,full:repeated,start:15,end:19})),[15,19]);
    assert.equal(match("An inte- gral.","An integral.","integral",true),"inte- gral");
    assert.throws(()=>match("High load. Low load.","load","load",true),/无法可靠对应/);
    const source="The speed increases. The load decreases. The angle stays fixed.";
    const translated="速度增加。载荷减小。角度保持不变。";
    assert.equal(match(source,translated,"载荷"),"The load decreases.");
    assert.equal(match(source,translated,"载荷减小。角度"),"The load decreases. The angle stays fixed.");
    assert.throws(()=>match(source,"合并成一句。","合并"),/无法可靠对应/);
  });
  test(edition+" · 图注不占正文段序，公式按内容校准",options,()=>{
    const {YD}=modules();
    const box=[0,0,900,100],figure={type:"chart",bbox:box};
    const prose={type:"paragraph",bbox:box,content:{paragraph_content:[{content:"The soil moves."}]}};
    const equation=text=>({type:"equation_interline",bbox:box,content:{math_content:text}});
    const el=(textContent,localName="p",tex)=>({textContent,localName,
      classList:{contains:()=>!!tex},querySelectorAll:()=>[],
      querySelector:q=>q==="img"&&localName==="figure"?{}:q==="annotation"&&tex?{textContent:tex}:null});
    const align=(blocks,nodes)=>YD.align({blocks,paper:{querySelectorAll:()=>nodes}});
    const img=el("","figure"),cap=el("图3. 位移"),body=el("土壤发生位移。");
    const blocks=YD.flatten([[figure,prose]]);
    blocks[0].captionRects=[{label:"fig3",box:[0,.11,.8,.14]}];
    const rows=align(blocks,[img,cap,body]);
    assert.equal(rows[1].quality,"图注");
    assert.equal(rows[2].quality,"段序");
    assert.equal(rows[2].b.idx,1);
    const tex="x = y + z\\tag{13}",f=el("x=y+z(13)","div",tex);
    const plain="a + b = \\frac{a}{c}",g=el("a+b","div",plain);
    const math=YD.flatten([[figure,equation(tex),prose,equation(plain)]]);
    const mixed=align(math,[img,cap,f,body,g]);
    assert.deepEqual(Array.from(mixed.slice(2),r=>r.quality),["公式","段序","公式"]);
    assert.equal(mixed[3].b.idx,2);
    const repeat=YD.flatten([[equation(tex),equation(tex)]]);
    assert.ok(!align(repeat,[f]).some(r=>r.quality==="公式"));
    assert.ok(!align(YD.flatten([[equation(tex)]]),[f,f]).some(r=>r.quality==="公式"));
  });
  test(edition+" · 跨段选文按页合并，跳过间隔并拒绝残缺的选区",options,async()=>{
    const ctx=modules(),tools=Object.create(ctx.ReaderTools.prototype);
    const calls=[],caches=new Set();
    tools.paragraphRanges=async(row,selection,pages)=>{
      caches.add(pages);calls.push(selection?.text||"all");
      const {pageIndex,anchorOffset,headOffset,text}=row;
      return [{pageIndex,anchorOffset,headOffset,text,anchor:true,head:true,
        position:{pageIndex,rects:[[anchorOffset,0,headOffset,5]]}}];
    };
    const part=(text,pageIndex,anchorOffset,headOffset,start=0,end=4)=>({
      row:{text,pageIndex,anchorOffset,headOffset},text,start,end,sentences:"全文内容"
    });
    const parts=[part("last",1,8,12,2),part("middle",1,12,18),part("first",2,0,5,0,1)];
    const ranges=await tools.pdfRanges(null,{parts});
    assert.equal(caches.size,1);
    assert.deepEqual(calls,["last","all","first"]);
    assert.equal(ranges.length,2);
    assert.equal(ranges[0].text,"last middle");
    assert.equal(ranges[0].position.rects.length,2);
    assert.equal(ranges[0].anchorOffset,8);
    assert.equal(ranges[0].headOffset,18);
    assert.ok(ranges[0].anchor&&!ranges[0].head&&ranges[1].head&&!ranges[1].anchor);
    assert.equal(ranges[1].text,"first");
    const gap=await tools.pdfRanges(null,{parts:[parts[0],part("after",1,40,45)]});
    assert.equal(gap[0].fragments.length,2);
    await assert.rejects(tools.pdfRanges(null,{parts:[parts[0],parts[0]]}),/重叠/);
    await assert.rejects(tools.pdfRanges(null,{parts:[...parts,part("third",3,0,5)]}),/相邻两页/);
  });
  test(edition+" · 选文决定高亮起始页和续页",options,async()=>{
    const ctx=modules();
    ctx.bridge=()=>({SH:ctx.LitMTrans.SentenceHighlight});
    ctx.Components={utils:{cloneInto:v=>v}};
    ctx.Zotero.Utilities={generateObjectKey:()=>"TEST"};
    const tools=Object.create(ctx.ReaderTools.prototype);
    const lines=["One complete sentence. This sentence","continues here. Only the final line remains."];
    const viewer={getPageView:i=>({pageLabel:"P"+i,viewport:{width:200,height:200,convertToViewportPoint:(x,y)=>[x,y]}}),
      pdfDocument:{getPageData:async({pageIndex:i})=>({viewBox:[0,0,200,200],
        chars:Array.from(lines[i===7?0:1],(u,k)=>({u,rect:[k,40,k+1,50]}))})}};
    tools.p={sync:{viewer},original:true};
    const box=[0,0,1,1],row={el:{innerText:"test"},quality:"文本",b:{page:7,kind:"p",text:"onecomplete",box,tail:{page:8,box}}};
    const full=lines.join(" ");
    const select=text=>{
      const start=full.indexOf(text);
      return tools.makeHighlight(row,{full,start,end:start+text.length,text,original:true});
    };
    const a=await select("One complete sentence.");
    assert.equal(a.position.pageIndex,7);
    assert.ok(!a.position.nextPageRects);
    const b=await select("This sentence continues here.");
    assert.equal(b.position.pageIndex,7);
    assert.equal(b.position.rects.length,1);
    assert.equal(b.position.nextPageRects.length,1);
    assert.equal(b.position.nextPageRects[0][0],0);
    const c=await select("Only the final line remains.");
    assert.equal(c.position.pageIndex,8);
    assert.equal(c.pageLabel,"P8");
    assert.match(c.sortIndex,/^00008\|/);
    assert.ok(!c.position.nextPageRects);
    row.b.tail.page=9;
    await assert.rejects(select("This sentence continues here."),/相邻两页/);
    row.quality="估算";
    assert.equal(tools.canMark(row),false);
  });
  test(edition+" · 书页引用识别和双语坐标",options,async()=>{
    const ctx=modules();
    const SH=ctx.LitMTrans.SentenceHighlight;
    const keys=text=>Array.from(SH.bookReferences(text),r=>r.kind+":"+r.number).sort();
    assert.deepEqual(keys("Fig. 7, Table Ⅲ, Appendix B, Sec. 2.3, Eq. (9), [6–8]"),
      ["appendix:B","citation:6","equation:9","figure:7","section:2.3","table:III"]);
    assert.deepEqual(keys("见第2节，图7及表Ⅲ，附录B。"),["appendix:B","figure:7","section:2","table:III"]);
    const viewport={width:200,height:100,convertToViewportRectangle:r=>r};
    const pdfDocument={getPage:async n=>{
      assert.equal(n,6);
      return {getAnnotations:async()=>[
        {subtype:"Link",url:"https://example.org",rect:[100,50,20,10]},
        {subtype:"Link",url:"file:///local",rect:[0,0,1,1]}
      ]};
    }};
    const viewer={pdfDocument,getPageView:()=>({viewport})};
    const book=new ctx.XiBook({p:{sync:{viewer}}},null,null,[5]);
    book.SH=SH;
    book.reader={cacheKey:(pane,n)=>pane+n,hoverPages:new Map([["source1",[]]])};
    assert.equal((await book.references("source",1)).length,0);
    const text="See Fig. 7.";
    book.savePage("source",1,[{text,lines:Array.from(text,(_,at)=>({at,rect:[at]}))}]);
    assert.equal(book.reader.hoverPages.size,0);
    const src=await book.references("source",1);
    assert.equal(src.length,2);
    assert.equal(src[0].rects[0][0],4);
    assert.equal(src[0].rects.at(-1)[0],9);
    assert.deepEqual(Array.from(src[1].rects[0]),[.1,.1,.5,.5]);
    book.savePage("translation",1,[{refs:[{kind:"figure",number:"7",rects:[[.2,.3,.4,.5]]}]}]);
    const tr=await book.references("translation",1);
    assert.equal(tr.length,1);
    assert.equal(tr[0].rects[0][0],.2);
    book.dead=true;
    assert.equal((await book.references("source",1)).length,0);
  });
}
