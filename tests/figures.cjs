// Run with node --test tests/figures.cjs. Only synthetic rectangles are used.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const vm=require("node:vm");
const ctx={Zotero:{debug(){}}};
vm.runInNewContext(readFileSync(join(__dirname,"../插件/组图.js"),"utf8"),ctx);
const {plan,View}=ctx.XiFigures;

const panel=(name,box,caption="")=>({kind:"fig",asset:name+".png",page:2,box,caption});
const grid=()=>[
  panel("a",[.10,.1,.48,.31]),
  panel("b",[.50,.1,.9,.31]),
  panel("c",[.10,.33,.48,.54]),
  {...panel("d",[.50,.33,.9,.54],"Fig. 3. (a) X (b) Y (c) Z (d) W"),captionTop:.56}
];
const nested=()=>[
  panel("b",[.30,.15,.52,.34]),
  panel("all",[.11,.10,.9,.66]),
  panel("c",[.56,.16,.86,.32],"Figure 7. (a) X (b) Y (c) Z")
];

test("Use an existing whole image even when it comes between its own panels",()=>{
  const blocks=nested(),[g]=plan(blocks);
  assert.equal(g.whole,true);
  assert.equal(g.leader,blocks[1]);
  assert.equal(g.number,"7");
  blocks[2].box=[.56,.16,.98,.32];
  assert.equal(plan(blocks).length,0);
});
test("A multi-row crop includes panel letters but excludes the shared caption",()=>{
  const blocks=grid();
  blocks[0].labels=[[.08,.08,.10,.096]];
  blocks[3].caption="d 图 3. （a）甲 （b）乙 （c）丙 （d）丁";
  const [g]=plan(blocks);
  assert.equal(g.whole,false);
  assert.ok(g.title.startsWith("图 3."));
  assert.ok(g.box[0]<.08&&g.box[1]<.08&&g.box[3]>=.54&&g.box[3]<.56);
});
test("Keep original images for ambiguous layouts",()=>{
  for(const change of [
    b=>b[0].page++,
    b=>b[1].caption="Fig. 2. Separate image",
    b=>b[3].caption="See also Fig. 3. (a) (b) (c)",
    b=>b[3].captionTop=.8,
    b=>b[3].captionTop=undefined,
    b=>b[0].box=[0,0,.02,.02],
    b=>b.push({kind:"p",page:2,box:[.10,.31,.44,.33]}),
    b=>b.forEach((q,i)=>q.box=[.1+i*.2,.3,.29+i*.2,.54])
  ]){
    const blocks=grid();change(blocks);
    assert.equal(plan(blocks).length,0,String(change));
  }
});
test("An unreadable whole image never hides its individual panels",async()=>{
  const blocks=nested();
  const imageMap=blocks.map(b=>({originalTarget:b.asset,cleanTarget:b.asset}));
  class Image{async decode(){throw Error("failed to decode");}}
  const p={blocks,parsed:{imageMap},ctx:{},study:{},win:{Image}};
  const view=p.study.figures=new View(p,{resourceURL:(_,file)=>file});
  await view.prepare({});
  assert.equal(view.groups.length,1);
  assert.ok(!view.groups[0].verified);
  assert.ok(!view.groups[0].crop);
});

test("An uncropped, wrong-page or incomplete PDF render keeps the panels",async()=>{
  const blocks=grid();
  const p={blocks,parsed:{},study:{},win:{setTimeout:f=>f()},
    sync:{viewer:{getPageView:()=>({viewport:{width:600,height:800,scale:1}})}}};
  const view=p.study.figures=new View(p,{});
  assert.equal(view.groups.length,1);
  const [l,t,r,b]=view.groups[0].box;
  const valid={page:3,cropped:true,width:Math.round(1800*(r-l)),height:Math.round(2400*(b-t)),dataURL:"data:image/png;base64,AA=="};
  let attempts=0,decodes=0;
  p.win.Image=class {async decode(){decodes++;}};
  for(const change of [{cropped:false},{page:4},{height:200},{width:10}]){
    const pageRenderer={async renderPage(){attempts++;return {...valid,...change};}};
    await view.prepare({deepSeekWebProvider:{pageRenderer}});
    assert.ok(!view.groups[0].crop);
  }
  assert.equal(attempts,4);
  assert.equal(decodes,0);
});
