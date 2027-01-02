# -*- coding: utf-8 -*-
"""Package the two editions from a shared tree and the pinned LitMTrans 2.2.0 distribution."""
import hashlib, json, zipfile, re, subprocess, urllib.request
from pathlib import Path
root=Path(__file__).resolve().parent
dist=root/"安装包"
dist.mkdir(exist_ok=True)
def binary(s):return s.encode("utf8")
def dump(obj):return binary(json.dumps(obj,ensure_ascii=False,indent=2))
def publish(files,label):
    meta=json.loads(files['manifest.json'])
    name=dist/f"息-轻量测试-{label}-v{meta['version']}.xpi"
    tmp=name.with_suffix(".tmp")
    for k,v in files.items():
        if '/' not in k and k.endswith(('.js','.mjs')):
            subprocess.run(["node","--input-type="+("module" if k.endswith(".mjs") else "commonjs"),"--check"],input=v,check=True)
    with zipfile.ZipFile(tmp,"w",zipfile.ZIP_DEFLATED) as z:
        for k,v in sorted(files.items()):
            info=zipfile.ZipInfo(k)
            info.create_system=3
            info.external_attr=0o100644 << 16
            z.writestr(info,v,compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(tmp) as z:
        assert z.testzip() is None and set(z.namelist())==set(files)
    tmp.replace(name)
    print(name,len(files),name.stat().st_size)
# Explicit inputs keep unrelated local files out of the public packages.
inputs="""bootstrap.js manifest.json logo.png oak.jpg print.xhtml reader.css
书页.js 排版.js 组图.js 控件.js 研读.js 管理.js 联动.js 阅读工具.js"""
files={name:(root/"插件"/name).read_bytes() for name in inputs.split()}
for name in ["LICENSE","CREDITS.md"]:
    files[name]=(root/name).read_bytes()
for name,data in files.items():
    if not name.endswith((".png",".jpg")):
        files[name]=data.replace(b"\r\n",b"\n")
# Embed the styles in the same bootstrap revision as the markup. A replaced XPI
# may keep the old stylesheet at an identical resource URL until the next restart.
styles=files.pop("reader.css").decode("utf-8-sig")
files["bootstrap.js"]+=binary("\nvar xiReaderCSS="+json.dumps(styles,ensure_ascii=False)+";\n")
src=root/'第三方'/'LitMTrans-2.2.0.xpi'
expected="ab74714aef1350250739904c8d16677b31a3de1a13a5f9813481c6a100f1130a"
def verify(data):
    if hashlib.sha256(data).hexdigest()!=expected:
        raise ValueError("LitMTrans 2.2.0 SHA-256 校验失败，请核对上游安装包")
if src.exists():
    verify(src.read_bytes())
else:
    url="https://github.com/SRT117/LitMTrans-Zotero/releases/download/v2.2.0/litmtrans-2.2.0.xpi"
    with urllib.request.urlopen(url,timeout=90) as response:
        data=response.read()
    verify(data)
    src.parent.mkdir(exist_ok=True)
    src.write_bytes(data)
# Both packages use Lit's isolated 3D scene, including its controls and paper textures.
with zipfile.ZipFile(src) as z:
    def source(name):return z.read('src/'+name).decode('utf-8-sig')
    for name in ['LICENSE','THIRD_PARTY_NOTICES.md','assets/vendor/three/LICENSE','assets/vendor/three/three.min.js']:
        files['book/'+name if '/' not in name else name]=z.read(name)
    for name in ['book-reader.js','sentence-highlight.js']:
        files['book/'+name]=binary(source(name).replace('chrome://litmtrans/content/','chrome://xiglassreader/content/'))
    katex=z.read("assets/vendor/katex/katex.min.css").decode("utf8")
    faces="".join(re.findall(r"@font-face\{[^}]*\}",katex))
    if "KaTeX_Size2" not in faces:raise ValueError("Missing KaTeX display fonts")
    files["bootstrap.js"]+=binary("\nvar xiMathFonts="+json.dumps(faces)+";\n")
    pixels=source('reader-images.js')
    files['figure.js']=binary("// Adapted from LitMTrans 2.2.0 reader-images.js (MIT, see book/LICENSE)\n"+pixels[pixels.index('  function applyThemePixels'):pixels.index('  function clearBackground')].replace('context, width, height)', 'context, width, height, theme)'))
    ui=source('workbench.xhtml')
    body=ui[ui.index('<div id="book-reader-overlay"'):ui.index('<div id="toast-region"')]
    css=source('workbench.css')
    files['book/reader.css']=binary(':root{--sans:"PingFang SC","苹方-简","Microsoft YaHei UI",sans-serif}*{box-sizing:border-box}body{margin:0}button{cursor:pointer;font:inherit;border:0;background:none} [hidden]{display:none!important}'+css[css.index('.book-reader-overlay {'):]
        + '\n.book-reader-cap,.book-reader-tray{background:#faf9f6;backdrop-filter:none}')
    files['book/index.xhtml']=binary("""<html xmlns="http://www.w3.org/1999/xhtml"><head><title>息 · 专注阅读</title>
<link rel="stylesheet" href="reader.css"/>
<script src="init.js"></script><script src="sentence-highlight.js"></script><script src="book-reader.js"></script>
</head><body>"""+body+"</body></html>")
    files["book/init.js"]=binary("window.LitMTrans={};")
publish(files,"依赖版")
with zipfile.ZipFile(src) as z:
    assert json.loads(z.read("manifest.json"))['version']=="2.2.0"
    original=z.read("bootstrap.js").decode("utf8")
    def between(a,b):return original[original.index(a):original.index(b,original.index(a))]
    scripts=re.findall(r'"([^"]+\.js)"',between('  const scripts = [','    "src/agent/contracts.js"'))
    scripts=[p for p in scripts if p not in ['src/updater.js','src/edge-local-translation.js','src/icon-reader.js','src/reader-image-theme.js']]
    scripts.append("src/agent/acquisition/platform-descriptor.js")
    add=set(scripts+['LICENSE','THIRD_PARTY_NOTICES.md','src/deepseek-web/DeepSeekActorParent.sys.mjs','src/deepseek-web/DeepSeekActorChild.sys.mjs'])
    add.update(n for n in z.namelist() if n.startswith(('assets/vendor/katex/','assets/vendor/licenses/','docs/licensing/')) and not n.endswith('/'))
    def private(s):
        return s.replace("LitMTransDeepSeek","XiCoreDeepSeek").replace("litmtrans-deepseek","xi-core-deepseek").replace("litmtrans-data","xi-core-data").replace("ai-literature-translator-data","xi-core-legacy-data").replace("chrome://litmtrans/content/","chrome://xiglasscore/content/")
    # Translate bundled migration prompts only. Keep real paths and shared preference keys intact.
    def migration_ui(s):
        return (s.replace("LitMTrans数据迁移","息 · 数据迁移").replace("LitMTrans 数据迁移","息 · 数据迁移")
                .replace("LitMTrans数据目录","息 · 数据目录").replace("正在迁移LitMTrans数据","正在迁移插件数据")
                .replace("已有的litmtrans文件夹","已有的数据文件夹").replace("包含documents的litmtrans文件夹","包含 documents 的数据文件夹")
                .replace("其中本地解析包 ${fmt(babelDocBytes)}、翻译引擎 ${fmt(edgeBytes)}、文献数据 ${fmt(documentsBytes)}、其他文件 ${fmt(otherBytes)}。","其中文献数据 ${fmt(documentsBytes)}。"))
    for n in sorted(add):
        body=z.read(n)
        if n=="src/secrets.js":
            body=body.replace(b'_findAll(origin = this.origin, realm = this.realm) {',b'_findAll(origin = this.origin, realm = this.realm) { if (parseInt(Zotero.version,10)>=11) return [];')
        if n.startswith("src/"):
            body=binary(private(body.decode('utf8').replace('if (!U.getPref?.("storageParent", "")) await this.migrateLegacyRoot();', '/* Skip legacy import. Explicit migration runs before init. */')))
        if n in {"src/controller.js","src/storage.js"}:
            body=binary(migration_ui(body.decode("utf8")))
        files["lit/"+n]=body
    code=between("var LitMTrans;","function shutdownAgentAcquisition")+between("var Cc =","function install()")
    code+=between("async function startup(", "  const scripts = [").replace("async function startup(","async function startCore(").replace('["content", "litmtrans", ""]','["content", "xiglasscore", ""]')
    code+="  const scripts="+json.dumps(scripts)+";\n"
    code+=between('  for (const script of scripts)', '  LitMTrans.Utils.migrateLegacyPreferences')
    # Keep upstream recovery and deferred migration before opening any cache writers.
    code+=migration_ui(between("  let storage = new LitMTrans.Storage();", "  LitMTransController = LitMTrans.createController"))
    code+='''  LitMTransController=LitMTrans.createController({id,version,rootURI});
  await LitMTransController.storage.init();
  return LitMTransController;
}
async function stopCore(){
  LitMTransController?.storage.shutdown();
'''
    code+=between('  LitMTransController = undefined;', 'function recordAgentShutdownProbe(name')
    files['core.js']=binary('// Adapted from LitMTrans 2.2.0 bootstrap.js. MIT, copyright 2026 SRT117. See lit/LICENSE.\n'+private(code))
    files['prefs.js']=z.read("prefs.js")
    files['lit/manifest.json']=z.read('manifest.json')
meta=json.loads(files['manifest.json'])
meta['name']='息 · 轻量测试 · 独立版'
meta['description']='在原生 PDF 阅读器内翻译文献，支持双语对照、专注阅读与 PDF 导出。'
files['manifest.json']=dump(meta)
files['bootstrap.js']=binary(files['bootstrap.js'].decode('utf8').replace('var standalone=false;', 'var standalone=true;'))
publish(files,"独立版")
