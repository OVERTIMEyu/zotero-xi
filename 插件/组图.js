// Build a display-only view. Never rewrite the translation, source or shared assets.
var XiFigures=(()=>{
  const heading=/^(?:[a-z]\s+)?((?:fig(?:ure)?\.?|图|図)\s*([a-z]?\d+)(?:\s|[.．:：、]|$))/i;
  const letter=/^[（(]?[a-z][)）]?(?:\s+[（(]?[a-z][)）]?)?$/i;
  const area=([l,t,r,b])=>Math.max(0,r-l)*Math.max(0,b-t);
  const intersection=(a,b)=>[Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])];
  const union=boxes=>[0,1,2,3].map(i=>(i<2?Math.min:Math.max)(...boxes.map(b=>b[i])));
  const file=path=>path?.split("/").pop()?.replace(/^p\d{3,}-/i,"");
  function unique(map,key,value){
    if(key)map.set(key,map.has(key)?null:value);
  }
  function plan(blocks){
    const groups=[];
    let run=[];
    for(const b of blocks){
      if(run.length&&b.page!==run[0].page)run=[];
      if(b.kind!=="fig"||!b.asset){run=[];continue;}
      const caption=(b.caption||"").trim(),id=caption.match(heading);
      if(!id&&caption&&!letter.test(caption)){run=[];continue;}
      run.push(b);
      if(!id)continue;
      const parts=run;run=[];
      if(parts.length<2||parts.length>36)continue;
      const leader=parts.reduce((x,y)=>area(x.box)>=area(y.box)?x:y);
      const whole=parts.every(q=>q===leader||
        area(q.box)>0&&area(q.box)<area(leader.box)*.65&&
        area(intersection(q.box,leader.box))>=.94*area(q.box));
      const title=caption.slice(caption.indexOf(id[1]));
      const panels=new Set(Array.from(title.matchAll(/[（(]([a-z])[)）]/gi),m=>m[1].toLowerCase()));
      const group={parts,page:b.page,number:id[2].toLowerCase(),title,whole,panels};
      if(whole){
        groups.push({...group,leader,box:leader.box});
        continue;
      }
      // Leave ordinary one-row figures to the existing side-by-side layout.
      if(parts.length<4||panels.size<3||!b.captionTop)continue;
      const box=union(parts.flatMap(q=>[q.box,...(q.labels||[])]));
      const [l,t,r,z]=box;
      if(r-l<.35||z-t<.18||b.captionTop<z-.003||b.captionTop-z>.055)continue;
      if(!parts.some(q=>q.box[1]>t+.45*(z-t)))continue;
      // Require a connected set of neighbouring panels, with no unrelated content inside.
      const connected=new Set([parts[0]]);
      for(const q of connected){
        const [x,y,u,v]=q.box;
        for(const other of parts)if(area(intersection([x-.06,y-.06,u+.06,v+.06],other.box))>0)connected.add(other);
      }
      if(connected.size!==parts.length)continue;
      const crop=[Math.max(0,l-.007),Math.max(0,t-.006),Math.min(1,r+.007),Math.min(1,z+.005,b.captionTop-.001)];
      if(blocks.some(q=>q.page===b.page&&!connected.has(q)&&area(intersection(crop,q.box))>.0001))continue;
      groups.push({...group,leader:parts[0],box:crop});
    }
    return groups;
  }

  class View {
    constructor(p,U){
      this.p=p;
      this.byURL=new Map();
      const assets=new Map();
      for(const b of p.blocks)if(b.kind==="fig")unique(assets,file(b.asset),b);
      for(const rec of p.parsed.imageMap||[]){
        const b=assets.get(file(rec.originalTarget));
        if(b&&rec.cleanTarget&&!rec.warning)unique(this.byURL,U.resourceURL(p.ctx.documentID,rec.cleanTarget),b);
      }
      this.groups=plan(p.blocks);
    }
    // Return the exact block for an image even if another entire figure went missing.
    identify(el){
      return this.byURL.get(el.querySelector("img")?.getAttribute("src"));
    }
    async prepare(c){
      const p=this.p,renderer=c.deepSeekWebProvider?.pageRenderer||c.layout?.lineService?.renderer;
      // Verify the actual full-size file before hiding any component images.
      const urls=new Map();
      for(const [url,b] of this.byURL)if(b)urls.set(b,url);
      for(const g of this.groups){
        if(p.dead||p.study.figures!==this)return;
        if(!g.whole||!urls.has(g.leader))continue;
        try{
          const image=new p.win.Image();
          image.src=urls.get(g.leader);
          await image.decode();
          g.verified=!!(image.naturalWidth&&image.naturalHeight);
        }catch(e){Zotero.debug("息 · 原图不可用，保留分图 "+String(e));}
      }
      if(!renderer)return;
      // Serialize page rasterisation, cap memory, and keep the original panels on any failure.
      let bytes=0,count=0;
      for(const g of this.groups){
        if(g.whole)continue;
        if(p.dead||p.study.figures!==this||count>=10||bytes>=48*1024*1024)break;
        const v=p.sync.viewer?.getPageView(g.page)?.viewport;
        if(!v?.width||!v.height||v.rotation||!v.scale)continue;
        const scale=Math.min(3,1900*v.scale/v.width,2550*v.scale/v.height);
        if(scale<.25||!Number.isFinite(scale))continue;
        count++;
        try{
          await new Promise(done=>p.win.setTimeout(done,16));
          if(p.dead||p.study.figures!==this)break;
          const result=await renderer.renderPage(p.rt,g.page+1,{bbox:g.box,scale,nativeColors:true,returnDataURL:true});
          if(p.dead||p.study.figures!==this)break;
          const {dataURL,width,height,cropped,page}=result||{};
          const [l,t,r,b]=g.box;
          if(!cropped||page!==g.page+1||!dataURL?.startsWith("data:image/png;base64,")||
            !(width>=250&&height>=150)||Math.abs(width-(r-l)*v.width*scale/v.scale)>4||
            Math.abs(height-(b-t)*v.height*scale/v.scale)>4)continue;
          const size=dataURL.length*2+width*height*4;
          if(bytes+size>48*1024*1024)continue;
          const img=new p.win.Image();img.src=dataURL;await img.decode();
          if(img.naturalWidth!==width||img.naturalHeight!==height)continue;
          g.crop={dataURL,width,height};bytes+=size;
        }catch(e){Zotero.debug("息 · 保留分图 "+String(e));}
      }
    }
    apply(rows){
      const p=this.p,byBlock=new Map();
      for(const row of rows)if(row.kind==="fig")unique(byBlock,this.identify(row.el),row);
      const remove=new Set();
      for(const g of this.groups){
        if(!g.verified&&!g.crop)continue;
        const pics=g.parts.map(b=>byBlock.get(b));
        if(!pics.every(row=>row?.el.parentElement===p.paper&&row.el.localName==="figure"&&row.el.querySelectorAll("img").length===1))continue;
        const first=pics[0].i,last=pics.at(-1).i;
        if(pics.some((r,i)=>i&&r.i<=pics[i-1].i))continue;
        // Omitted figures may have been restored on either side of a real
        // paragraph. Collect those inserted figures only, never the intervening text.
        const restored=pics.every(r=>r.el.dataset.xiRestored==="true");
        const span=restored?pics:rows.slice(first,last+1);
        const isLabel=r=>{
          if(r?.el.localName!=="p"||r.el.querySelector("img,math,.katex,a"))return false;
          const text=r.el.textContent.trim().toLowerCase();
          return letter.test(text)&&text.match(/[a-z]/g).every(c=>g.panels.has(c));
        };
        if(!span.every(r=>pics.includes(r)||isLabel(r)))continue;
        const next=rows[last+1],match=next?.el.localName==="p"&&next.el.textContent.trim().match(heading);
        if(match&&match[2].toLowerCase()!==g.number&&!restored)continue;
        // Never discard a translated caption or an unrelated inline description.
        const captions=pics.flatMap(r=>[...r.el.querySelectorAll("figcaption")]);
        if(captions.some(cap=>{
          const text=cap.textContent.trim();
          return text&&!letter.test(text)&&text.match(heading)?.[2].toLowerCase()!==g.number;
        }))continue;
        const row=byBlock.get(g.leader),img=row.el.querySelector("img");
        if(g.whole&&img.complete&&!img.naturalWidth)continue;
        if(g.crop){
          img.style.removeProperty("--themed-image");
          img.style.aspectRatio=g.crop.width+" / "+g.crop.height;
          img.style.width=Math.min(82,(g.box[2]-g.box[0])*92)+"%";
          img.onload=()=>{p.study.themeImage(img);p.sync.schedule();};
          img.src=g.crop.dataURL;
        }
        row.grouped=true;row.b={...g.leader,box:g.box};
        img.title="图 "+g.number+" · 单击放大";
        const firstLabel=rows[first-1];
        if(!restored&&isLabel(firstLabel)&&g.parts[0].caption?.trim().toLowerCase()===firstLabel.el.textContent.trim().toLowerCase())remove.add(firstLabel);
        for(const r of span)if(r!==row)remove.add(r);
        for(const cap of captions)cap.remove();
        if(match&&match[2].toLowerCase()===g.number&&
          !/^(?:fig(?:ure)?\.?\s*[a-z]?\d+\s+(?:shows?|illustrates?|depicts?|presents?)\b|[图図]\s*[a-z]?\d+\s*(?:显示|表明|展示|给出|所示))/i.test(next.el.textContent.trim()))next.b=row.b;
        else{
          const main=captions.find(cap=>heading.test(cap.textContent.trim()));
          if(main&&!restored)row.el.append(main);
          else p.add(row.el,"figcaption","",g.title);
        }
      }
      if(remove.size){
        for(const r of remove)r.el.remove();
        let i=0;
        for(const row of rows)if(!remove.has(row)){row.i=i;rows[i++]=row;}
        rows.length=i;
      }
      return remove.size;
    }
  }
  return {plan,View};
})();
