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
    assert.equal(panel.bar.events.get("pointermove")?.size||0,+live);
    assert.equal(win.events.get("blur")?.size||0,+live);
    for(const el of [panel.bar,panel.bottom,panel.tools.drawer])assert.equal(el.style.has("--xi-source"),live);
  }
  return {prefs,panel,edges,media,check,observers,sources,lights};
}
test("省电卡片默认开启，反复切换和关闭面板都释放玻璃资源",()=>{
  const {prefs,edges,panel,check,observers,sources,lights}=setup();
  check(false);assert.equal(panel.main.dataset.material,"card");
  for(let i=0;i<20;i++){
    prefs.set("yidu.testing.powerSave",false);edges.update();edges.update();check(true);
    prefs.set("yidu.testing.powerSave",true);edges.update();check(false);
  }
  prefs.set("yidu.testing.powerSave",false);edges.update();edges.disconnect();
  assert.equal(observers.size+sources.size+lights.size,0);
});
test("关闭省电后恢复上次材质，随系统选项响应透明度变化",()=>{
  const {prefs,edges,panel,media,check}=setup();
  prefs.set("yidu.material","solid");
  prefs.set("yidu.testing.powerSave",false);edges.update();
  assert.equal(panel.main.dataset.material,"solid");check(false);
  prefs.set("yidu.material","auto");edges.update();check(false);
  const mq=media.get("(prefers-reduced-transparency:no-preference)");
  mq.matches=true;for(const f of mq.events.get("change"))f();check(true);
  prefs.set("yidu.testing.powerSave",true);edges.update();check(false);
  assert.equal(prefs.get("yidu.material"),"auto");
  edges.disconnect();assert.equal(mq.events.get("change").size,0);
});
