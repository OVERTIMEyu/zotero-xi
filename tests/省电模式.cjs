// Run with node --test tests/*.cjs after building both editions.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");

function setup(){
  const prefs=new Map(),sources=new Map(),observers=new Set(),lights=new Set();
  const env={Zotero:{Prefs:{get:key=>prefs.get(key)},Utilities:{generateObjectKey:()=>String(sources.size)}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../插件/控件.js"),"utf8"),env);
  function element(){
    const events=new Map(),style=new Map(),classList=new Set();
    classList.contains=classList.has;classList.remove=classList.delete;
    style.setProperty=style.set;style.removeProperty=style.delete;
    return {events,style,classList,dataset:{},querySelector:()=>null,setAttribute(){},
      addEventListener(k,f){if(!events.has(k))events.set(k,new Set());events.get(k).add(f);},
      removeEventListener(k,f){events.get(k)?.delete(f);},
      remove(){lights.delete(this);}};
  }
  const media=new Map();
  const win=Object.assign(element(),{
    CSS:{supports:()=>true},
    ResizeObserver:class{constructor(callback){this.callback=callback;}observe(){observers.add(this);}disconnect(){observers.delete(this);}},
    matchMedia(q){if(!media.has(q))media.set(q,element());return media.get(q);}
  });
  const panel={win,main:element(),views:element(),bar:element(),bottom:element(),scroll:element(),
    tools:{toc:element(),drawer:element()},add(parent){const node=element();if(parent===this.main)lights.add(node);else node.animate=()=>({cancel(){}});return node;},
    doc:{mozSetImageElement(id,source){if(source)sources.set(id,source);else sources.delete(id);}}};
  const edges=env.XiUI.edges(panel);
  function check(live,pointer=live){
    assert.equal(sources.size,+live);
    assert.equal(lights.size,+pointer);
    assert.equal(observers.size,live?2:1);
    assert.equal(panel.main.events.get("pointermove")?.size||0,+pointer);
    assert.equal(win.events.get("blur")?.size||0,+pointer);
    for(const el of [panel.bar,panel.bottom,panel.tools.toc,panel.tools.drawer])assert.equal(el.style.has("--xi-source"),live);
  }
  return {prefs,panel,edges,media,check,observers,sources,lights};
}
test("高级材质默认关闭，反复切换和关闭面板都释放玻璃资源",()=>{
  const {prefs,edges,panel,check,observers,sources,lights}=setup();
  check(false);assert.equal(panel.main.dataset.material,"card");
  for(let i=0;i<20;i++){
    prefs.set("yidu.testing.advancedMaterial",true);edges.update();edges.update();check(true);
    prefs.set("yidu.testing.advancedMaterial",false);edges.update();check(false);
  }
  prefs.set("yidu.testing.advancedMaterial",true);edges.update();edges.disconnect();
  assert.equal(observers.size+sources.size+lights.size,0);
});

test("专注阅读独立于主界面材质，退出时恢复所选效果",()=>{
  const {prefs,panel,edges,check}=setup();
  for(const style of ["glass","blur","card"]){
    prefs.set("yidu.testing.advancedMaterial",style!=="card");
    prefs.set("yidu.testing.materialStyle",style);
    edges.update();check(style!=="card",style==="glass");
    panel.main.classList.add("booking");
    edges.update();check(false);
    assert.equal(panel.main.dataset.material,"focus");
    assert.equal(prefs.get("yidu.testing.materialStyle"),style);
    panel.main.classList.remove("booking");
    edges.update();check(style!=="card",style==="glass");
    assert.equal(panel.main.dataset.material,style);
  }
  edges.disconnect();
});

test("简单模糊只共享背景，回切玻璃恢复指针动效，关掉后记住材质",()=>{
  const {prefs,panel,edges,media,check,sources}=setup();
  prefs.set("yidu.testing.advancedMaterial",true);edges.update();check(true);
  const id=[...sources.keys()][0];
  for(let i=0;i<5;i++){
    prefs.set("yidu.testing.materialStyle","blur");edges.update();check(true,false);
    assert.equal(panel.main.dataset.material,"blur");
    prefs.set("yidu.testing.materialStyle","glass");edges.update();check(true);
    assert.ok(sources.has(id));
  }
  prefs.set("yidu.testing.materialStyle","blur");
  prefs.set("yidu.testing.advancedMaterial",false);edges.update();check(false);
  prefs.set("yidu.testing.advancedMaterial",true);edges.update();check(true,false);
  const mq=media.get("(prefers-reduced-transparency:reduce)");
  mq.matches=true;for(const f of mq.events.get("change"))f();check(true,false);
  prefs.delete("yidu.testing.advancedMaterial");prefs.set("yidu.testing.powerSave",false);
  edges.update();check(false);
  edges.disconnect();assert.equal(mq.events.get("change").size,0);
});

test("快速跨控件只绘制最后的目标，高光不覆盖开关说明文字",()=>{
  const {prefs,panel,edges,lights,observers}=setup();
  let paint;
  Object.assign(panel.win,{
    requestAnimationFrame(fn){paint=fn;return 1;},
    cancelAnimationFrame(){paint=null;}
  });
  Object.assign(panel.main,{
    clientLeft:1,clientTop:0,getBoundingClientRect:()=>({left:6,top:4})
  });
  panel.scroll.contains=()=>false;
  prefs.set("yidu.testing.advancedMaterial",true);edges.update();
  const [glint]=lights,[move]=panel.main.events.get("pointermove");
  function control(selector,top){
    return {isConnected:true,clientWidth:29,ownerDocument:panel.doc,matches:()=>false,
      contains(el){return el===this;},
      closest(query){return query.split(",").includes(selector)?this:query.includes(".drawer")?panel.tools.drawer:null;},
      getBoundingClientRect:()=>({left:23,top,width:29,height:17})};
  }
  const file=control("button",740),button=control("button",165),label=control("label.tick",165);
  const toggle=control("input[role=switch]",165),sync=control("button",740);
  sync.matches=query=>query.includes("[role=switch]");
  const hover=target=>move({target,pointerType:"mouse",clientX:33,clientY:170});
  hover(file);hover(button);
  panel.scroll.getBoundingClientRect=()=>({width:0,height:0});
  [...observers].at(-1).callback();
  assert.equal(typeof paint,"function","收起面板时保留下一帧的指针位置");
  paint();
  assert.equal(glint.style.transform,"translate3d(16px,161px,0)");
  assert.equal(glint.style.height,"17px");assert.ok(glint.classList.has("lit"));
  const chapter=control("button",210);
  chapter.matches=query=>query===".chapter";
  panel.win.getComputedStyle=el=>({borderTopLeftRadius:el.radius});
  for(const [height,radius] of [[36,"12px"],[55,"14px"],[36,"12px"]]){
    chapter.radius=radius;
    chapter.getBoundingClientRect=()=>({left:23,top:210,width:340,height});
    hover(chapter);paint();
    assert.equal(glint.style.borderRadius,radius);
  }
  for(const target of [label,toggle,sync]){
    hover(file);hover(target);
    assert.equal(paint,null);assert.ok(!glint.classList.has("lit"));
  }
  edges.disconnect();
});

test("沿用旧版选择，新开关优先，系统高对比度时停用背景采样",()=>{
  const {prefs,edges,panel,media,check}=setup();
  prefs.set("yidu.testing.powerSave",false);edges.update();check(true);
  prefs.set("yidu.material","solid");edges.update();check(false);
  prefs.set("yidu.testing.advancedMaterial",true);edges.update();check(true);
  const mq=media.get("(prefers-contrast:more),(forced-colors:active)");
  mq.matches=true;for(const f of mq.events.get("change"))f();check(false);
  assert.equal(panel.main.dataset.material,"card");
  mq.matches=false;for(const f of mq.events.get("change"))f();check(true);
  prefs.set("yidu.testing.advancedMaterial",false);edges.update();check(false);
  assert.equal(prefs.get("yidu.material"),"solid");
  edges.disconnect();assert.equal(mq.events.get("change").size,0);
});

test("收起面板后释放闲置资源，保护重开、任务和网页",()=>{
  const ctx={};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../插件/bootstrap.js"),"utf8")+"\nthis.Panel=Panel;",ctx);
  let disposed=0,next;
  const panel=Object.assign(Object.create(ctx.Panel.prototype),{
    study:{},rt:{},dispose(){disposed++;},win:{setTimeout(fn){next=fn;}}
  });
  panel.releaseHidden();assert.equal(disposed,0);
  panel.hidden=true;panel.busy=true;panel.releaseHidden();
  panel.busy=false;panel.study.printing=true;next();
  panel.study.printing=false;panel.refreshing=1;next();
  panel.refreshing=0;panel.rt.deepSeekBrowser={};next();
  assert.equal(disposed,0);
  panel.rt={};panel.releaseHidden();assert.equal(disposed,1);
});
