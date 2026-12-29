// Build page-only groups. The stream rows, scroll anchors and saved Markdown stay intact.
var XiPages=(()=>{
  const title=/^(?:图|図|fig(?:ure)?\.?)\s*[A-Z]?\d+[a-z]?(?:[.．:：、]|\s|$)/i;
  const panel=/^[（(][a-zA-Z0-9]{1,2}[)）]/;
  function caption(row){
    if(!row||row.kind!=="p"||row.el.querySelector("img,table,.katex-display"))return false;
    const text=row.el.textContent.trim();
    for(const br of row.el.querySelectorAll("br")){
      const range=row.el.ownerDocument.createRange();
      range.selectNodeContents(row.el);range.setStartAfter(br);
      if(title.test(range.toString().trim()))return true;
    }
    return title.test(text)||panel.test(text)&&text.length<240||
      (text.length<=40&&/[/／]\s*[\w%°μ·²³-]{1,10}$/i.test(text));
  }
  function beside(first,last,next){
    if(first.page!==next.page)return false;
    const [,y,,z]=first.box,[l,t,,b]=next.box;
    return l>=last.box[2]-.015&&Math.min(z,b)-Math.max(y,t)>.72*Math.max(z-y,b-t);
  }
  function plan(p,rows){
    const {U}=bridge(p.win),images=new Map(),assets=new Map();
    const key=path=>path.split("/").pop().replace(/^p\d{3,}-/i,"");
    for(const b of p.blocks)if(b.kind==="fig"&&b.asset){
      const name=key(b.asset);
      assets.set(name,assets.has(name)?null:b);
    }
    for(const rec of p.parsed.imageMap||[]){
      const b=assets.get(key(rec.originalTarget||""));
      if(b&&rec.cleanTarget)images.set(U.resourceURL(p.ctx.documentID,rec.cleanTarget),b);
    }
    const items=[];
    for(let i=0;i<rows.length;i++){
      const row=rows[i];
      const prior=items.at(-1);
      if(row.kind==="fig"){
        const b=row.grouped?row.b:images.get(row.el.querySelector("img").getAttribute("src"))||row.b;
        if(b.kind==="fig"){
          const captions=[];
          while(captions.length<3&&caption(rows[i+1]))captions.push(rows[++i]);
          const pic={b,row,captions};
          if(prior?.pics&&beside(prior.pics[0].b,prior.pics.at(-1).b,b)){
            prior.pics.push(pic);
            const box=prior.b.box;
            box[1]=Math.min(box[1],b.box[1]);box[2]=b.box[2];box[3]=Math.max(box[3],b.box[3]);
          }else items.push({b:{...b,box:[...b.box]},pics:[pic]});
          continue;
        }
      }
      const next=rows[i+1];
      const tableTitle=/^(表|Table)\s*\d+/i.test(row.el.textContent.trim())&&next?.el.querySelector("table")&&next.b.kind==="table";
      const b=tableTitle?next.b:row.b;
      if(prior?.rows&&prior.b===b)prior.rows.push(row);
      else items.push({b,rows:[row]});
    }
    return items;
  }
  // A line break may join "(c) h=15cm" and the overall title in a single
  // paragraph. Split clones only, keeping inline math and selection targets.
  function parts(row){
    const copy=row.el.cloneNode(true);
    if(title.test(copy.textContent.trim()))return {main:copy};
    for(const br of copy.querySelectorAll("br")){
      const range=copy.ownerDocument.createRange();
      range.selectNodeContents(copy);range.setStartAfter(br);
      if(!title.test(range.toString().trim()))continue;
      const main=copy.cloneNode(false);main.append(range.extractContents());br.remove();
      return {sub:copy,main};
    }
    return {sub:copy};
  }
  function render(p,parent,item,links,col,height){
    const a=p.add;
    const block=(host,id,cls="")=>{
      const el=a(host,"div","block "+cls);el.dataset.block=id;return el;
    };
    const add=(host,row,copy=row.el.cloneNode(true))=>{
      host.append(copy);links.set(copy,row);
    };
    if(item.rows){
      const el=block(parent,item.b.idx,item.b.reference?"citation":"");
      for(const row of item.rows)add(el,row);
      return;
    }
    const {pics}=item;
    const plate=a(parent,"div","plate"),line=a(plate,"div","pictureLine");
    const widest=col==="wide" ? .88 : .432;
    const total=item.b.box[2]-item.b.box[0];
    // Set the actual image boxes, not just object-fit in oversized hit areas.
    // Natural aspect ratios keep all three baselines and both outer edges even.
    const ratios=pics.map(({b,row})=>{
      const img=row.el.querySelector("img");
      return img.naturalWidth/img.naturalHeight||800*(b.box[2]-b.box[0])/(height*(b.box[3]-b.box[1]));
    });
    const sum=ratios.reduce((a,b)=>a+b,0),gap=8*(pics.length-1);
    const h=Math.min(Math.max(...pics.map(({b})=>b.box[3]-b.box[1]))*height,
      Math.max(1,800*Math.min(widest,total)-gap)/sum);
    line.style.width="calc("+(sum*h).toFixed(2)+"px * var(--figScale,1) + "+gap+"px)";
    line.style.gridTemplateColumns=ratios.map(r=>Math.max(1,Math.round(r*1000))+"fr").join(" ");
    const titles=[];
    for(const {row,b,captions} of pics){
      const el=block(line,b.idx,"panel");
      add(el,row);
      for(const img of el.querySelectorAll("img")){
        img.style.width="100%";img.style.height="calc("+h.toFixed(2)+"px * var(--figScale,1))";
      }
      for(const cap of captions){
        const {main,sub}=parts(cap);
        if(sub)add(el,cap,sub);
        if(main)titles.push({el,row:cap,main});
      }
    }
    if(titles.length>1){
      // Separate figures share a line but keep their own column centres and titles.
      line.style.width="100%";line.style.gridTemplateColumns="repeat("+pics.length+", minmax(0,1fr))";
      for(const img of line.querySelectorAll("img"))img.style.width="calc(100% * var(--figScale,1))";
    }
    for(const {el,row,main} of titles){
      const target=titles.length===1?block(plate,"caption-"+item.b.idx,"plateTitle"):el;
      add(target,row,main);
    }
  }
  function compose(p,root,rows){
    const a=p.add,links=new WeakMap(),pages=new Map();
    for(const item of plan(p,rows)){
      const n=item.b.page;
      if(!pages.has(n))pages.set(n,[]);
      pages.get(n).push(item);
    }
    for(const [n,items] of [...pages].sort(([a],[b])=>a-b)){
      const page=a(root,"div","sheet");page.dataset.page=n;
      a(page,"div","folio",String(n+1));
      const v=p.sync.viewer.getPageView(n)?.viewport;
      const height=Math.round(800*(v?.height/v?.width||1.414));
      page.style.height=height+"px";
      const bands=[];
      for(const item of items){
        const [x,y,r]=item.b.box;
        const col=r<=.5||r<.535&&x<.4?"left":x>.47&&r>.51?"right":"wide";
        const wide=col==="wide";
        let band=bands.at(-1);
        if(!band||band.wide!==wide){
          band={wide,top:y,columns:{}};bands.push(band);
        }
        band.top=Math.min(y,band.top);
        if(!band.columns[col])band.columns[col]=a(page,"div","column "+col);
        render(p,band.columns[col],item,links,col,height);
      }
      fit(page,bands,height);
    }
    return links;
  }
  function fit(page,bands,height){
    const room=height*.91;
    const referenceBands=bands.filter(({columns:{left,right}})=>
      left?.lastElementChild?.classList.contains("citation")&&right?.firstElementChild?.classList.contains("citation"));
    let mathFont=0;
    function measure(font,pictures){
      page.style.fontSize=font+"px";page.style.setProperty("--figScale",pictures);
      if(font!==mathFont){XiStudy.fitMath(page);mathFont=font;}
      if(page.classList.contains("compact")){
        // Rebalance only contiguous references, preserving their reading order.
        for(const {columns:{left,right}} of referenceBands){
          const diff=(right.offsetHeight-left.offsetHeight)/2;
          let budget=Math.abs(diff);
          const entries=[];
          const candidates=diff>0?right.children:[...left.children].reverse();
          for(const entry of candidates){
            if(!entry.classList.contains("citation")||entry.offsetHeight>budget*2)break;
            entries.push(entry);
            budget-=entry.offsetHeight;
            if(budget<=0)break;
          }
          if(entries.length){
            if(entries[0].parentElement===right)left.append(...entries);
            else right.prepend(...entries.reverse());
          }
        }
      }
      let used=0;
      for(const band of bands){
        band.height=Math.max(...Object.values(band.columns).map(el=>el.offsetHeight))+4;
        used+=band.height;
      }
      return used;
    }
    // Use one body size across pages where possible. Recover space from figures
    // before reducing type. Images retain their aspect ratios via object-fit.
    const hasPictures=!!page.querySelector(".plate");
    const max=hasPictures ? .82 : 1;
    let font=15,used=measure(font,max);
    if(used>room){
      page.classList.add("compact");
      used=measure(font,max);
    }
    if(used>room){
      if(referenceBands.length){
        page.style.setProperty("--refSize","8.7px");
        used=measure(font,max);
      }
      const minimum=hasPictures ? .48 : 1;
      if(minimum<1)used=measure(font,minimum);
      while(used>room&&font>9){font-=.5;used=measure(font,minimum);}
      if(used<room&&minimum<1){
        let lo=minimum,hi=max;
        for(let k=0;k<4;k++){
          const mid=(lo+hi)/2;
          if(measure(font,mid)<=room)lo=mid;else hi=mid;
        }
        used=measure(font,lo);
      }
    }
    const scale=Math.min(1,room/used);
    let spare=Math.max(0,room-used),end=height*.045;
    for(const band of bands){
      const gap=Math.min(spare,Math.max(0,band.top*height-end));
      spare-=gap;end+=gap;
      for(const column of Object.values(band.columns)){
        column.style.top=end+"px";
        column.style.transformOrigin="top center";
        column.style.transform=scale<1?"scale("+scale+")":"none";
      }
      end+=band.height*scale;
    }
  }
  return {compose};
})();
