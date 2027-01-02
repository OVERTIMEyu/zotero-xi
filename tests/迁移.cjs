// Run against the bundled startup path after building the XPI.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const dist = path.join(__dirname, "../安装包");
const { version } = require("../插件/manifest.json");
const file = fs.readdirSync(dist).find(f => f.endsWith("独立版-v"+version+".xpi"));
const core = execFileSync("python", ["-c",
  "import sys,zipfile;sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read('core.js'))",
  path.join(dist, file)], {encoding:"utf8"});

// Skip unrelated Gecko registration. Exercise the actual migration/init order.
const start = core.slice(core.indexOf("  let storage = new LitMTrans.Storage();"), core.indexOf("async function stopCore"));
async function boot({pending="", offline=false, blocked=false}) {
  const prefs = {storageParent:"old",pendingStorageParent:pending};
  const events = [];
  class Storage {
    constructor(){ this.root=prefs.storageParent; }
    async stat(){ return offline ? null : {type:"directory"}; }
    async migrateTo(dir){
      assert.equal(prefs.pendingStorageParent,"");
      events.push("move "+dir);
      if(blocked)throw Error("occupied");
      prefs.storageParent=dir;
      return [];
    }
    async init(){ events.push("init "+this.root); }
  }
  class ProgressWindow {
    ItemProgress = class { setProgress(){} };
    changeHeadline(){} show(){} startCloseTimer(){} close(){}
  }
  const env = {
    id:"test",version,rootURI:"",Zotero:{ProgressWindow,getMainWindow:()=>({})},
    Services:{prompt:{alert:()=>events.push("warn"),confirm:()=>false}},
    LitMTrans:{Storage,Utils:{getPref:k=>prefs[k],setPref:(k,v)=>prefs[k]=v},
      createController:()=>({storage:new Storage()})}
  };
  await vm.runInNewContext("(async()=>{"+start+")()",env);
  return events;
}
test("独立版在打开缓存前完成预约迁移，无预约时只读取已有位置",async()=>{
  assert.deepEqual(await boot({pending:"new"}),["move new","init new"]);
  assert.deepEqual(await boot({}),["init old"]);
});
test("迁移失败保留原路径，磁盘离线且拒绝恢复时禁止创建空库",async()=>{
  assert.deepEqual(await boot({pending:"new",blocked:true}),["move new","warn","init old"]);
  assert.deepEqual(await boot({offline:true,pending:"new"}),[]);
});
