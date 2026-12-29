// Run after 构建.py. Exercise the exact modules shipped in the two XPIs.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path"),fs=require("node:fs"),vm=require("node:vm");
const {execFileSync}=require("node:child_process");
const root=path.join(__dirname,"..");
const {version}=JSON.parse(fs.readFileSync(path.join(root,"插件/manifest.json"),"utf8"));
for(const edition of ["独立版","依赖版"]){
  const file=path.join(root,"安装包","息-"+edition+"-v"+version+".xpi");
  test(edition+" · 书页引用识别和双语坐标",{skip:!fs.existsSync(file)&&"请先运行构建脚本"},async()=>{
    const code=execFileSync("python",["-c",[
      "import sys,zipfile",
      "z=zipfile.ZipFile(sys.argv[1])",
      "sys.stdout.buffer.write(z.read('book/sentence-highlight.js')+b'\\n'+z.read('书页.js'))"
    ].join("\n"),file],{encoding:"utf8"});
    const ctx={LitMTrans:{},Zotero:{debug:msg=>assert.fail(msg)}};
    vm.runInNewContext(code,ctx);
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
