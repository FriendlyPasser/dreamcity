import { Application, Container, Graphics, Sprite } from 'pixi.js';
import { City, createDemo, iso, uniso, zoomAt, specs, palette, seeded, type Kind, type Building } from './core';
import { ArtCache, polygon } from './art';
import './style.css';
const icons:Record<string,string>={home:'⌂',shop:'▤',tower:'▥',tree:'♧',select:'↖',erase:'⌫'};
document.querySelector<HTMLDivElement>('#app')!.innerHTML=`
 <main id="scene" aria-label="等距城市画布"></main>
 <header class="topbar"><div class="brand"><span class="brand-mark">⌂</span><div><h1>梦城 <span>DREAMCITY</span></h1><p>把日子，建成喜欢的样子。</p></div></div><div class="top-actions"><span class="prototype"><i></i> M0 · 街区实验室</span><button id="help" aria-label="操作说明">?</button></div></header>
 <aside class="intro"><div class="eyebrow">A LITTLE PLACE TO CALL HOME</div><h2>一座城，<br>从一个小小的想法开始。</h2><p>挑一栋喜欢的房子，<br>在街角留下一点你的颜色。</p><div class="town-label"><i></i> 银杏街区 <span>晴 · 轻风</span></div></aside>
 <aside class="inspector"><div class="panel-title">街区手记 <span>01</span></div><div class="stat"><span>已建建筑 / 树木</span><strong id="count">0</strong></div><div class="stat"><span>城市大小</span><b>128 × 128</b></div><hr><div class="eyebrow">选一抹颜色</div><div class="swatches">${palette.map((p,i)=>`<button class="swatch ${i===0?'active':''}" style="--swatch:${p}" data-color="${i}" aria-label="${['樱花粉','薄荷绿','天空蓝','银杏黄','丁香紫'][i]}" aria-pressed="${i===0}"></button>`).join('')}</div><p class="selected" id="selected">花园住宅 <span>2 × 2 格 · 3 层</span></p><div class="hint">空地点击建造<br>按住空格或右键拖动画面<br>滚轮缩放 · Esc 浏览</div><button id="grid" class="text-button" aria-pressed="false">▦ 显示网格</button><button id="reset" class="text-button">◎ 回到街区</button><details><summary>性能观测</summary><p id="perf">正在测量…</p><button id="stress" class="text-button">载入密集测试城</button><p>切换测试城会替换当前临时建造。</p></details></aside>
 <div id="toast" role="status">欢迎来到银杏街区。选一块空地，种下你的第一栋房子。</div>
 <nav class="toolbar" aria-label="建造工具"><div class="tool-group">${(['select','home','shop','tower','tree','erase'] as const).map((k,i)=>`<button data-tool="${k}" class="tool ${k==='home'?'active':''}" aria-pressed="${k==='home'}"><span class="tool-icon">${icons[k]}</span><span>${{select:'浏览',home:'住宅',shop:'小店',tower:'公寓',tree:'树木',erase:'拆除'}[k]}</span><kbd>${i+1}</kbd></button>`).join('')}</div></nav>
 <footer><span><i></i> 慢慢来，城市会长大。</span><div class="zoom-controls"><button id="minus" aria-label="缩小">−</button><span id="zoom">100%</span><button id="plus" aria-label="放大">+</button></div><span class="footer-right">程序绘制 · 每一栋都不一样</span></footer>
 <dialog id="help-dialog"><h2>欢迎来到梦城</h2><p>这是 M0 建造与画面原型，暂不包含人口、经济和存档。</p><p>点击底部工具，再点击空地建造。建筑不能重叠，也不能放在道路上。</p><p>浏览工具可拖动画面；其他工具下按住空格、右键或中键拖动。滚轮以指针为中心缩放。</p><p>拆除工具点击建筑任意可见面即可移除。数字 1–6 切换工具，G 显示网格，Esc 返回浏览。</p><button id="close-help">开始建造</button></dialog>`;
const app=new Application();await app.init({resizeTo:window,backgroundAlpha:0,antialias:true,resolution:Math.min(devicePixelRatio,2),autoDensity:true});
document.querySelector('#scene')!.appendChild(app.canvas);
const world=new Container(),ground=new Graphics(),objects=new Container(),overlay=new Graphics();world.addChild(ground,objects,overlay);app.stage.addChild(world);
const cache=new ArtCache(app);let city=createDemo(),tool='home',color=0,grid=false,hover:{x:number;y:number}|null=null;
let camera={x:innerWidth*.5,y:innerHeight*.52-2048,zoom:1};
const sprites=new Map<number,Sprite>();let ordered:Building[]=[];
const status=(s:string)=>{document.querySelector('#toast')!.textContent=s;};
function updateCount(){document.querySelector('#count')!.textContent=String(city.buildings.size);}
function visibleBounds(){const p=[uniso(-camera.x/camera.zoom,-camera.y/camera.zoom),uniso((innerWidth-camera.x)/camera.zoom,-camera.y/camera.zoom),uniso(-camera.x/camera.zoom,(innerHeight-camera.y+180)/camera.zoom),uniso((innerWidth-camera.x)/camera.zoom,(innerHeight-camera.y+180)/camera.zoom)];return {x0:Math.max(0,Math.floor(Math.min(...p.map(v=>v.x)))-3),x1:Math.min(127,Math.ceil(Math.max(...p.map(v=>v.x)))+3),y0:Math.max(0,Math.floor(Math.min(...p.map(v=>v.y)))-3),y1:Math.min(127,Math.ceil(Math.max(...p.map(v=>v.y)))+3)};}
function paintGround(){
 ground.clear();const b=visibleBounds();
 for(let y=b.y0;y<=b.y1;y++)for(let x=b.x0;x<=b.x1;x++){
 const p=iso(x,y),road=city.roads[y*128+x],pts=[p,iso(x+1,y),iso(x+1,y+1),iso(x,y+1)];
 const edge=Math.min(x,y,127-x,127-y),r=seeded(x*971+y*673+8);
 if(edge<3){for(let i=0;i<14+edge*12;i++){const q=iso(x+r(),y+r());ground.circle(q.x,q.y,.7+r()).fill({color:0xc5c9a8,alpha:.18+edge*.15});}continue;}
 ground.poly(pts.flatMap(t=>[t.x,t.y])).fill(road?0xd8dce0:((x+y)%2?0xeeeedd:0xf0f0e1));
 if(grid)ground.poly(pts.flatMap(t=>[t.x,t.y])).stroke({color:0xc0cbbd,width:.6,alpha:.6});
 if(road){const alongX=x%7!==4;const a=alongX?iso(x+.25,y+.5):iso(x+.5,y+.25),e=alongX?iso(x+.75,y+.5):iso(x+.5,y+.75);ground.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color:0xfaf7ee,width:1.5});
 if(x%7===4&&y%7===4)for(let n=0;n<4;n++){const t=.1+n*.2;polygon(ground,[iso(x+t,y+.1),iso(x+t+.1,y+.1),iso(x+t+.1,y+.3),iso(x+t,y+.3)],0xfaf7ee,false);}
 }else if(r()<.18){ground.circle(p.x+4,p.y+12,1).fill({color:0xc5ba90,alpha:.4});}
 }
}
function updateObjects(){
 const b=visibleBounds();ordered=[];
 for(const entry of city.buildings.values())if(entry.x+entry.w>=b.x0&&entry.x<=b.x1&&entry.y+entry.d>=b.y0&&entry.y<=b.y1)ordered.push(entry);
 ordered.sort((a,b)=>(a.x+a.y+a.w+a.d)-(b.x+b.y+b.w+b.d)||a.x-b.x);
 const shown=new Set(ordered.map(b=>b.id));for(const [id,s]of sprites){if(!city.buildings.has(id)){s.destroy();sprites.delete(id);}else s.visible=shown.has(id);}
 ordered.forEach((b,index)=>{let s=sprites.get(b.id);if(!s){const art=cache.get(b);s=new Sprite(art.texture);s.position.set(iso(b.x,b.y).x+art.x,iso(b.x,b.y).y+art.y);sprites.set(b.id,s);objects.addChild(s);}s.visible=true;objects.setChildIndex(s,index);});
}
function render(){world.position.set(camera.x,camera.y);world.scale.set(camera.zoom);paintGround();updateObjects();paintHover();document.querySelector('#zoom')!.textContent=Math.round(camera.zoom*100)+'%';updateCount();}
function screenWorld(x:number,y:number){return {x:(x-camera.x)/camera.zoom,y:(y-camera.y)/camera.zoom};}
function cell(x:number,y:number){const p=screenWorld(x,y),q=uniso(p.x,p.y);return {x:Math.floor(q.x),y:Math.floor(q.y)};}
let picked:Building|undefined;
function hitBuilding(x:number,y:number){const p=screenWorld(x,y);for(let i=ordered.length-1;i>=0;i--){const b=ordered[i],o=iso(b.x,b.y),lx=p.x-o.x,ly=p.y-o.y;
 if(b.kind==='tree'){if(Math.abs(lx)<24&&ly>-55&&ly<20)return b;continue;}
 const h=b.floors*22+8,w=b.w,d=b.d;
 const poly=[iso(0,0,h),iso(w,0,h),iso(w,0),iso(w,d),iso(0,d),iso(0,d,h)];let inside=false;
 for(let j=0,k=poly.length-1;j<poly.length;k=j++){const a=poly[j],v=poly[k];if((a.y>ly)!==(v.y>ly)&&lx<(v.x-a.x)*(ly-a.y)/(v.y-a.y)+a.x)inside=!inside;}
 if(inside)return b;
 }return undefined;}
function paintHover(){overlay.clear();if(!hover)return;
 if(tool==='erase'&&picked){const b=picked;polygon(overlay,[iso(b.x,b.y),iso(b.x+b.w,b.y),iso(b.x+b.w,b.y+b.d),iso(b.x,b.y+b.d)],0xe5a6a2);overlay.alpha=.65;return;}
 if(!(tool in specs))return;const s=specs[tool as Kind],{x,y}=hover,ok=city.canPlace(x,y,s.w,s.d);if(x<0||y<0||x>=128||y>=128)return;
 polygon(overlay,[iso(x,y),iso(x+s.w,y),iso(x+s.w,y+s.d),iso(x,y+s.d)],ok?0x82b5a1:0xdf9696);overlay.alpha=.55;
}
function selectTool(t:string){tool=t;document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>{const active=b.dataset.tool===t;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});const s=specs[t as Kind];document.querySelector('#selected')!.innerHTML=s?`${s.label}<span>${s.w} × ${s.d} 格${s.floors?` · ${s.floors} 层`:''}</span>`:t==='erase'?'拆除工具<span>点击建筑或树木移除</span>':'浏览街区<span>拖动探索你的城市</span>';app.canvas.style.cursor=t==='select'?'grab':'crosshair';paintHover();}
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>b.onclick=()=>selectTool(b.dataset.tool!));
document.querySelectorAll<HTMLButtonElement>('[data-color]').forEach(b=>b.onclick=()=>{color=Number(b.dataset.color);document.querySelectorAll<HTMLElement>('[data-color]').forEach(e=>{e.classList.toggle('active',e===b);e.setAttribute('aria-pressed',String(e===b));});});
let down:{x:number;y:number;cx:number;cy:number;pan:boolean}|null=null,space=false,moved=false;
app.canvas.addEventListener('contextmenu',e=>e.preventDefault());
app.canvas.addEventListener('pointerdown',e=>{if(e.button>2)return;down={x:e.clientX,y:e.clientY,cx:camera.x,cy:camera.y,pan:space||e.button!==0||tool==='select'};moved=false;app.canvas.setPointerCapture(e.pointerId);});
app.canvas.addEventListener('pointermove',e=>{if(down){const dx=e.clientX-down.x,dy=e.clientY-down.y;if(Math.hypot(dx,dy)>5)moved=true;if(down.pan){camera.x=down.cx+dx;camera.y=down.cy+dy;render();}}
 hover=cell(e.clientX,e.clientY);picked=tool==='erase'?hitBuilding(e.clientX,e.clientY):undefined;paintHover();});
app.canvas.addEventListener('pointerup',e=>{if(!down)return;const pan=down.pan;down=null;if(!moved&&!pan){hover=cell(e.clientX,e.clientY);if(tool==='erase'){const b=hitBuilding(e.clientX,e.clientY);if(b){city.remove(b.id);status('留一点空白，新的想法会在这里发生。');}else status('这里没有可以拆除的建筑。');}else if(tool in specs){const b=city.place(tool as Kind,hover.x,hover.y,color,(hover.x+hover.y)%3);status(b?`一处${specs[tool as Kind].label}，让街区更像家了。`:'这块位置放不下，请选择地图内没有道路或建筑的空地。');}render();}});
app.canvas.addEventListener('pointercancel',()=>{down=null;});app.canvas.addEventListener('pointerleave',()=>{if(!down){hover=null;paintHover();}});
function zoom(value:number,x=innerWidth/2,y=innerHeight/2){camera=zoomAt(camera,{x,y},Math.max(.3,Math.min(2.5,value)));render();}
app.canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(camera.zoom*Math.exp(-e.deltaY*.0012),e.clientX,e.clientY);},{passive:false});
function toggleGrid(){grid=!grid;const b=document.querySelector('#grid')!;b.textContent=grid?'▦ 隐藏网格':'▦ 显示网格';b.setAttribute('aria-pressed',String(grid));paintGround();}
document.querySelector<HTMLButtonElement>('#grid')!.onclick=toggleGrid;
function home(){const z=Math.min(.82,Math.max(.35,(innerWidth-80)/1250));camera={x:innerWidth*.51,y:innerHeight*.50-2048*z,zoom:z};render();}
document.querySelector<HTMLButtonElement>('#reset')!.onclick=home;
document.querySelector<HTMLButtonElement>('#minus')!.onclick=()=>zoom(camera.zoom/1.2);document.querySelector<HTMLButtonElement>('#plus')!.onclick=()=>zoom(camera.zoom*1.2);
let stress=false;document.querySelector<HTMLButtonElement>('#stress')!.onclick=()=>{stress=!stress;city=createDemo(stress);for(const s of sprites.values())s.destroy();sprites.clear();document.querySelector('#stress')!.textContent=stress?'返回示例街区':'载入密集测试城';status(stress?'已载入密集城市，测试数据替换了当前临时街区。':'已返回银杏街区示例。');home();};
const dialog=document.querySelector<HTMLDialogElement>('#help-dialog')!;document.querySelector<HTMLButtonElement>('#help')!.onclick=()=>dialog.showModal();document.querySelector<HTMLButtonElement>('#close-help')!.onclick=()=>dialog.close();
window.addEventListener('keydown',e=>{if(dialog.open)return;if(e.code==='Space'){space=true;e.preventDefault();}if(e.key==='Escape')selectTool('select');if(e.key.toLowerCase()==='g')toggleGrid();const n=Number(e.key);if(n>=1&&n<=6)selectTool(['select','home','shop','tower','tree','erase'][n-1]);});window.addEventListener('keyup',e=>{if(e.code==='Space')space=false;});window.addEventListener('blur',()=>{space=false;down=null;});
let lastWidth=innerWidth,lastHeight=innerHeight;window.addEventListener('resize',()=>{camera.x+=(innerWidth-lastWidth)/2;camera.y+=(innerHeight-lastHeight)/2;lastWidth=innerWidth;lastHeight=innerHeight;render();});
let frames:number[]=[];app.ticker.add(t=>{frames.push(t.elapsedMS);if(frames.length>300)frames.shift();if(frames.length%30===0){const avg=frames.reduce((a,b)=>a+b,0)/frames.length;document.querySelector('#perf')!.textContent=`${Math.round(1000/avg)} FPS · ${ordered.length} 可见物件 · ${cache.size} 缓存纹理`;}});
// Read-only diagnostics used by manual/browser acceptance checks.
Object.defineProperty(window,'dreamcity',{get:()=>({buildings:city.buildings.size,visible:ordered.length,textures:cache.size,camera:{...camera},frames:[...frames],mapSize:128,stress,tool})});
home();selectTool('home');
