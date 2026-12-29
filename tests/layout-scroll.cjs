// node --test tests/layout-scroll.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../插件/研读.js'),'utf8');
const proto=vm.runInNewContext(source+'\nXiStudy.prototype');

function fixture(count,mode=0){
  let reads=0;
  const boxes=Array.from({length:count},(_,i)=>{
    const top=i*230+(i%2)*24,height=200-(i%2)*33;
    return {top,height,bottom:top+height};
  });
  const pdf=boxes.map((b,i)=>({div:{index:i,getBoundingClientRect(){reads++;return b}}}));
  const children=boxes.map((b,i)=>({dataset:{page:String(i)},index:i,getBoundingClientRect(){reads++;return {...b,top:b.top*2,bottom:b.bottom*2,height:b.height*2}}}));
  const viewer={getPageView:i=>pdf[i],spreadMode:mode,scrollMode:0};
  const study=Object.assign(Object.create(proto),{sheets:{children},p:{sync:{viewer}}});
  return {study,boxes,pdf,children,reads:()=>reads,reset:()=>{reads=0}};
}

test('native and translated page locations match a linear scan, including boundaries and gaps',()=>{
  for(const n of [0,1,7,80,1000]){
    const {study,boxes,reads,reset}=fixture(n);
    for(const pdf of [true,false]){
      for(const b of boxes.concat({bottom:-200})){
        for(const dx of [-1,0,1,75]){
          const y=b.bottom+dx;
          const i=boxes.findIndex(r=>r.bottom>y);
          reset();
          const result=study.pageAt(y*(pdf?1:2),pdf);
          assert.equal(result?.target.index,n===0?undefined:i<0?n-1:i);
          assert.ok(reads()<=Math.ceil(Math.log2(Math.max(1,n)))+1);
        }
      }
    }
  }
});

test('spreads, missing views, resized pages and missing translations',()=>{
  const {study,boxes,pdf,children}=fixture(7,1);
  boxes[0].bottom=500;
  assert.equal(study.pageAt(460,true).target.index,0);
  study.p.sync.viewer.spreadMode=0;boxes[0].bottom=200;
  pdf[3]=undefined;
  assert.equal(study.pageAt(690,true).target.index,4);
  assert.equal(study.pageAt(1380,false).target.index,4);
  boxes[4].height=0;
  assert.equal(study.pageAt(690,true).target.index,5);
  children.splice(5,1);
  assert.equal(study.pageAt(690,true).target.index,6);
});

test('late page lookup measures at most 11 boxes and suppresses echoed events',()=>{
  const {study,reads,reset,boxes}=fixture(1000);
  const top=boxes[999].top+30;
  let written;
  const container={getBoundingClientRect:()=>({top}),scrollTop:160};
  const scroll={getBoundingClientRect:()=>({top:0}),scrollTop:0};
  Object.assign(study.p.sync,{container,echo:{pdf:160},write:(side,to,y)=>{written={side,to,y}}});
  study.p.scroll=scroll;
  study.oldSync=true;
  study.layoutFollow('pdf');
  assert.equal(reads(),0);
  study.layoutFollow('pdf',true);
  assert.deepEqual(written,{side:'tr',to:scroll,y:2*top});
  assert.ok(reads()<=12); // Includes the target rectangle.
  reset();study.pageAt(top,true);
  console.log('Page 1000 source rectangle reads:',reads());
});
