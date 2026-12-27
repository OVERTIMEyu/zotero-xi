function translationStrategy(win){
  const {c,U}=bridge(win);
  return U.getPref("translationMode",c.getSettings().translationMode)==="chunked"?"chunked":"full_context";
}

// Read the local CLI status only. Neither credentials nor CLI output enter the UI.
async function checkCodex(win){
  const exe=await codexPath();
  const {Subprocess}=ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
  const proc=await Subprocess.call({command:exe,arguments:["login","status"],stderr:"pipe"});
  let expired=false;
  const timer=win.setTimeout(()=>{expired=true;proc.kill();},8000);
  async function discard(pipe){while(await pipe.readString()){}}
  try{
    const [result]=await Promise.all([proc.wait(),discard(proc.stdout),discard(proc.stderr),proc.stdin.close()]);
    if(expired)throw Error("检测超时，请重试");
    return result.exitCode===0;
  }finally{win.clearTimeout(timer);}
}
async function codexPage(p,body,act){
  const a=p.add;
  body.classList.add("codexPage");
  const card=a(body,"div","cacheCard");
  a(card,"strong","","Codex · Windows");
  const status=a(card,"p","hint");
  const use=act("使用 Codex 翻译",()=>{
    if(p.busy)return;
    Zotero.Prefs.set("yidu.engine","codex");p.engineUI();p.tools.close();p.note("Codex · 已选用");
  },"primary");
  const retry=act("重新检测",probe);
  a(body,"small","hint","沿用本机登录。检测不提交文献，翻译使用账号额度。");
  async function probe(){
    use.disabled=retry.disabled=true;status.textContent="正在检测登录状态";XiUI.icon(status,"spinner");
    try{
      const ready=await checkCodex(p.win);
      status.textContent=ready?"已登录":"未检测到登录，请先登录 Codex 桌面端再重试";
      use.disabled=!ready||p.busy;
    }catch(e){status.textContent=displayMessage(e.message);}
    finally{retry.disabled=false;}
  }
  await probe();
}

var XiCleanup={
  running:false,
  async guard(c,doc){
    const id=doc.id,s=c.storage;
    if(c!==currentCore()||typeof id!=="string"||!/^\d+-[A-Z0-9]{8}$/.test(id)||
      doc.path!==PathUtils.join(s.documentsRoot,id)||s.documentDir(id)!==doc.path)throw Error("文献目录不匹配");
    for(const path of [s.root,s.documentsRoot,doc.path]){
      const file=Zotero.File.pathToFile(path);
      if(!file.isDirectory()||file.isSymlink())throw Error("不能清理链接目录");
    }
    await s.assertDocumentCleanupAllowed(id);
    if(c.parser.active?.has(id)||[...panels.values()].some(q=>q.ctx?.documentID===id&&
      (q.busy||q.study.printing||q.study.entering||q.study.focus)))throw Error("文献正在使用");
  },
  async run(p,c,docs,all){
    if(this.running||p.busy)throw Error("有任务正在运行");
    const s=c.storage,removed=new Set();
    let skipped=0,count=0;
    this.running=true;
    try{
      for(const doc of docs){
        try{
          await this.guard(c,doc);
          if(all){
            await s.clearDocumentSubcategory(doc.id,"all");
            if(await IOUtils.exists(doc.path))throw Error("未完全清除");
            removed.add(doc.id);count++;continue;
          }
          let changed=false;
          for(const key of ["deepseekWeb","logs"]){
            if(!Object.values(doc.categories||{}).some(cat=>cat.key===key&&cat.bytes>0))continue;
            await s.clearDocumentSubcategory(doc.id,key);changed=true;
          }
          if(await IOUtils.exists(s.path(doc.id,"mineru-result"))){
            await this.guard(c,doc);
            if(s._cacheActivities)throw Error("任务进行中");
            const release=s.beginActivity();
            try{
              if(await p.tools.trimRaw(c,doc.id))changed=true;
              else skipped++;
            }finally{release();}
          }
          if(changed)count++;
        }catch(e){skipped++;Zotero.debug("息 · 跳过清理 "+doc.id+" "+e.message);}
      }
      for(const q of panels.values())if(removed.has(q.ctx?.documentID)&&!q.dead){
        q.study.closePreview?.();q.tools.close();q.sync.clear();
        try{await q.refresh();}catch(e){q.fail(e);}
      }
      return {count,skipped};
    }finally{this.running=false;}
  },
  async ask(p,c,docs,all){
    const scope="涉及全部 "+docs.length+" 篇文献，包括其他插件共用的文献数据。保留 Zotero 原件、笔记、批注、附件和登录设置。";
    if(all){
      const input={value:""};
      if(!Services.prompt.prompt(p.win,"清空所有数据",scope+"\n\n将永久删除解析、译文、图片、对话及缓存，无法撤销。输入「清空」确认。",input,null,{} )||input.value!=="清空")return;
    }else if(!p.tools.confirm(scope+"\n\n仅清理网页翻译页图、日志与请求审计，以及已完成解析的 MinerU 原始包和解压副本。保留正文、图表、译文及续译记录。"))return;
    const {count,skipped}=await this.run(p,c,docs,all);
    p.tools.close();await p.study.open("数据管理");
    const text="已清理 "+count+" 篇"+(skipped?" · 跳过 "+skipped+" 篇，请检查任务或解析完整性":"");
    p.note(text);
    if(p.tools.kind==="study")p.tools.body.prepend(elem(p.doc,"div","notice",text));
  }
};
