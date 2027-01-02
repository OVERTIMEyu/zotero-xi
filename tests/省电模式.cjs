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
    ResizeObserver:class{observe(){observers.add(this);}disconnect(){observers.delete(this);}},
    matchMedia(q){if(!media.has(q))media.set(q,element());return media.get(q);}
  });
  const panel={win,main:element(),views:element(),bar:element(),bottom:element(),scroll:element(),
    tools:{drawer:element()},add(){const node=element();lights.add(node);return node;},
    doc:{mozSetImageElement(id,source){if(source)sources.set(id,source);else sources.delete(id);}}};
  const edges=env.XiUI.edges(panel);
  function check(live){
    assert.equal(sources.size,+live);
    assert.equal(lights.size,+live);
    assert.equal(observers.size,live?2:1);
    assert.equal(panel.main.events.get("pointermove")?.size||0,+live);
    assert.equal(win.events.get("blur")?.size||0,+live);
    for(const el of [panel.bar,panel.bottom,panel.tools.drawer])assert.equal(el.style.has("--xi-source"),live);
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
