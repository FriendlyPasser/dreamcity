import { Application, Container, Graphics, Sprite } from 'pixi.js';
import { City, createDemo, createEmpty, iso, uniso, zoomAt, seeded, lPath, roadShape, ZONE_OF, SERVICE_KINDS, SERVICE_COLOR, type Building, type Point, type Zone, type ServiceKind } from './core';
import { ArtCache, polygon, heightOf, INK } from './art';
import { newState, upgradeState, step, census, computeDemand, analyze, dateLabel, ROAD_COST, TREE_COST, SERVICES, type SimState, type Analysis } from './sim';
import { saveGame, loadGame } from './save';
import { Vehicles } from './vehicles';
import { LANE_CAPACITY } from './traffic';
import './style.css';
type Tool = 'select'|'road'|'zoneR'|'zoneC'|'zoneI'|'service'|'tree'|'erase';
const TOOLS:Tool[]=['select','road','zoneR','zoneC','zoneI','service','tree','erase'];
const TOOL_INFO:Record<Tool,{icon:string;label:string;desc:string;hint:string}>={
 select:{icon:'↖',label:'浏览',desc:'浏览城市',hint:'拖动画面探索'},
 road:{icon:'═',label:'道路',desc:'道路',hint:`拖动铺设 L 形道路 · ¥${ROAD_COST}/格`},
 zoneR:{icon:'⌂',label:'住宅区',desc:'住宅区',hint:'拖动框选 · 靠近道路的空地会长出住宅'},
 zoneC:{icon:'▤',label:'商业区',desc:'商业区',hint:'拖动框选 · 居民多了，小店就会开张'},
 zoneI:{icon:'⚙',label:'工业区',desc:'工业区',hint:'拖动框选 · 提供岗位，但会拉低周边地价'},
 service:{icon:'⚑',label:'公共',desc:'公共设施',hint:'选一种设施，点击临路空地建造 · 2×2'},
 tree:{icon:'♧',label:'树木',desc:'银杏树',hint:`点击种树 · ¥${TREE_COST} · 提升周边地价`},
 erase:{icon:'⌫',label:'拆除',desc:'拆除',hint:'点击建筑拆除，拖动清空道路与分区'},
};
const ZONE_TOOL:Partial<Record<Tool,Zone>>={zoneR:1,zoneC:2,zoneI:3};
const ZONE_COLOR=[0,0x6cc497,0x86a5e8,0xf2b84b];
// Info layers: value read from the analysis, and whether high is good.
type Layer='none'|'traffic'|'landValue'|'happiness'|'pollution'|'noise'|ServiceKind;
const LAYERS:[Layer,string][]=[['none','无'],['traffic','交通拥堵'],['landValue','地价'],['happiness','满意度'],['pollution','污染'],['noise','噪音'],...SERVICE_KINDS.map(k=>[k,`${SERVICES[k].label}覆盖`] as [Layer,string])];
const BAD_HIGH=new Set<Layer>(['pollution','noise','traffic']);
document.querySelector<HTMLDivElement>('#app')!.innerHTML=`
 <main id="scene" aria-label="等距城市画布"></main>
 <header class="topbar"><div class="top-actions"><div class="hud" role="group" aria-label="城市概况"><span title="人口">居民 <b id="pop">0</b></span><span title="资金">资金 <b id="money">0</b></span><span id="date" class="date"></span>
 <div class="speeds" role="group" aria-label="游戏速度">${['⏸','▶','▶▶','▶▶▶'].map((s,i)=>`<button data-speed="${i}" aria-label="${['暂停','一倍速','二倍速','三倍速'][i]}" aria-pressed="${i===1}" class="${i===1?'active':''}">${s}</button>`).join('')}</div></div><button id="help" aria-label="操作说明">?</button></div></header>
 <aside class="inspector"><div class="panel-title">城市手记 <span>M2</span></div>
 <div class="stat"><span>居民 / 岗位</span><b id="jobs">0 / 0</b></div><div class="stat"><span>满意度</span><b id="mood">—</b></div><div class="stat"><span>平均通勤</span><b id="commute">—</b></div><div class="stat"><span>上月收支</span><b id="balance">—</b></div><div class="stat"><span>建筑 / 树木</span><b id="count">0</b></div>
 <hr><div class="eyebrow">城市需求</div><div class="demand">${['住宅','商业','工业'].map((n,i)=>`<div class="bar" data-z="${i+1}"><span>${n}</span><div><i id="d${i}"></i></div></div>`).join('')}</div>
 <p class="selected" id="selected"></p><div class="hint" id="hint"></div>
 <div class="services" id="services" hidden>${SERVICE_KINDS.map(k=>`<button data-service="${k}" title="${SERVICES[k].desc}" aria-pressed="false"><b>${SERVICES[k].label}</b><span>¥${SERVICES[k].cost.toLocaleString('zh-CN')} · 月 ¥${SERVICES[k].upkeep}</span></button>`).join('')}</div>
 <label class="layer"><span>信息图层</span><select id="layer">${LAYERS.map(([k,n])=>`<option value="${k}">${n}</option>`).join('')}</select></label>
 <details class="finance"><summary>财政 · 税率与预算</summary>
 ${(['r','c','i'] as const).map((k,i)=>`<label class="slider"><span>${['住宅税','商业税','工业税'][i]}</span><input type="range" min="0" max="20" step="1" data-tax="${k}"><b id="tax-${k}"></b></label>`).join('')}
 <label class="slider"><span>服务预算</span><input type="range" min="50" max="150" step="10" id="budget"><b id="budget-v"></b></label>
 <div class="ledger" id="ledger"></div></details>
 <div class="row"><button id="save" class="text-button">⇩ 存档</button><button id="load" class="text-button">⇧ 读档</button></div>
 <div class="row"><button id="new" class="text-button">◇ 新城市</button><button id="demo" class="text-button">◈ 示例街区</button></div>
 <div class="row"><button id="grid" class="text-button" aria-pressed="false">▦ 网格</button><button id="reset" class="text-button">◎ 回到中心</button></div>
 <details><summary>性能观测</summary><p id="perf">正在测量…</p><button id="stress" class="text-button">载入密集测试城</button><p>切换城市会替换当前未存档的进度。</p></details></aside>
 <div id="toast" role="status">欢迎来到银杏街区。铺路、划区，看城市慢慢长大。</div>
 <nav class="toolbar" aria-label="建造工具"><div class="tool-group">${TOOLS.map((k,i)=>`<button data-tool="${k}" class="tool" aria-pressed="false"><span class="tool-icon">${TOOL_INFO[k].icon}</span><span>${TOOL_INFO[k].label}</span><kbd>${i+1}</kbd></button>`).join('')}</div></nav>
 <footer><span><i></i> 慢慢来，城市会长大。</span><div class="zoom-controls"><button id="minus" aria-label="缩小">−</button><span id="zoom">100%</span><button id="plus" aria-label="放大">+</button></div><span class="footer-right">程序绘制 · 每一栋都不一样</span></footer>
 <dialog id="help-dialog"><h2>欢迎来到梦城</h2><p>新城市先在大道边建一座「水电站」（公共工具），没有水电的分区不会生长。然后用「道路」拖出街道，用住宅、商业、工业刷子框选道路两侧 3 格内的空地。</p><p>派出所、消防站、小学、诊所、公园沿道路网覆盖周边，覆盖越好地价和满意度越高；工业带来污染和噪音。满意度低时居民会搬走，长期空置的建筑会被废弃。右侧「信息图层」可查看地价、污染、噪音、满意度和各设施覆盖。</p><p>「财政」里可调住宅、商业、工业税率和服务预算：加税增加收入但压低需求和满意度，预算影响覆盖半径和维护费。每月按税收结算。</p><p>浏览工具拖动画面；其他工具下按住空格、右键或中键拖动。滚轮缩放。数字 1–8 切换工具，P 暂停，G 网格，Esc 浏览。每月自动存档。</p><button id="close-help">开始建造</button></dialog>`;
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
const app=new Application();await app.init({resizeTo:window,backgroundAlpha:0,antialias:true,resolution:Math.min(devicePixelRatio,2),autoDensity:true});
$('#scene').appendChild(app.canvas);
// Cars sit between ground and buildings: buildings never stand on roads, so only shadows (correctly) fall over them.
const world=new Container(),ground=new Graphics(),cars=new Graphics(),objects=new Container(),overlay=new Graphics();world.addChild(ground,cars,objects,overlay);
const vehicles=new Vehicles(cars);app.stage.addChild(world);
const cache=new ArtCache(app);
let city=createDemo(),sim:SimState=freshSim(city),tool:Tool='select',grid=false,hover:Point|null=null,speed=1,stress=false;
let serviceKind:ServiceKind='utility',layer:Layer='none',analysis:Analysis|null=null;
// Analysis feeds the info layers; recomputed lazily after edits, refreshed for free by each sim step.
function getAnalysis(){if(!analysis)analysis=analyze(city,sim);return analysis;}
let camera={x:innerWidth*.5,y:innerHeight*.52-2048,zoom:1};
const sprites=new Map<number,{sprite:Sprite;key:string}>();let ordered:Building[]=[];
function freshSim(c:City){const s=newState(7),k=census(c);s.demand=computeDemand(k,s.taxes,s.happiness);s.pop=k.pop;s.jobs=k.cJobs+k.iJobs;return s;}
const status=(s:string)=>{$('#toast').textContent=s;};
const yuan=(n:number)=>`¥${Math.round(n).toLocaleString('zh-CN')}`;
function updateHud(){
 $('#mood').textContent=sim.pop?`${Math.round(sim.happiness*100)}%`:'—';
 $('#commute').textContent=sim.commute?`${Math.round(sim.commute)} 分钟`:'—';
 for(const k of ['r','c','i'] as const){$<HTMLInputElement>(`[data-tax="${k}"]`).value=String(sim.taxes[k]);$(`#tax-${k}`).textContent=`${sim.taxes[k]}%`;}
 $<HTMLInputElement>('#budget').value=String(Math.round(sim.budget*100));$('#budget-v').textContent=`${Math.round(sim.budget*100)}%`;
 const L=sim.ledger;$('#ledger').innerHTML=sim.day<30?'<span>第一个月结束后显示账目</span>':`<span>税收</span><b>+${yuan(L.tax)}</b><span>道路维护</span><b>−${yuan(L.roads)}</b><span>公共设施</span><b>−${yuan(L.services)}</b><span>树木养护</span><b>−${yuan(L.trees)}</b>`;
 $('#pop').textContent=sim.pop.toLocaleString('zh-CN');$('#money').textContent=yuan(sim.money);$('#money').classList.toggle('negative',sim.money<0);
 $('#date').textContent=dateLabel(sim.day);$('#jobs').textContent=`${sim.pop} / ${sim.jobs}`;
 const net=sim.lastIncome-sim.lastUpkeep;$('#balance').textContent=sim.day<30?'—':`${net>=0?'+':'−'}${yuan(Math.abs(net))}`;
 $('#count').textContent=String(city.buildings.size);
 [sim.demand.r,sim.demand.c,sim.demand.i].forEach((v,i)=>{const e=$(`#d${i}`);e.style.width=`${Math.abs(v)*50}%`;e.style.left=v>=0?'50%':`${50-Math.abs(v)*50}%`;e.classList.toggle('neg',v<0);});
}
function visibleBounds(){const p=[uniso(-camera.x/camera.zoom,-camera.y/camera.zoom),uniso((innerWidth-camera.x)/camera.zoom,-camera.y/camera.zoom),uniso(-camera.x/camera.zoom,(innerHeight-camera.y+180)/camera.zoom),uniso((innerWidth-camera.x)/camera.zoom,(innerHeight-camera.y+180)/camera.zoom)];return {x0:Math.max(0,Math.floor(Math.min(...p.map(v=>v.x)))-3),x1:Math.min(127,Math.ceil(Math.max(...p.map(v=>v.x)))+3),y0:Math.max(0,Math.floor(Math.min(...p.map(v=>v.y)))-3),y1:Math.min(127,Math.ceil(Math.max(...p.map(v=>v.y)))+3)};}
// Distance (in tiles, capped) from roads, zones or buildings; drives sidewalks and the noise dissolve around the district.
let dev=new Uint8Array(128*128),devDirty=true;
function computeDev(){
 dev.fill(255);const q:number[]=[];
 for(let i=0;i<128*128;i++)if(city.roads[i]||city.cells[i]||city.zones[i]){dev[i]=0;q.push(i);}
 for(let h=0;h<q.length;h++){const i=q[h],x=i%128,y=(i/128)|0,n=dev[i]+1;if(n>6)continue;
  for(const [dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>127||Y>127)continue;const j=Y*128+X;if(dev[j]>n){dev[j]=n;q.push(j);}}}
 devDirty=false;
}
const isRoad=(x:number,y:number)=>city.road(x,y);
const CONFETTI=[0xf6c343,0xf08aa0,0x86a5e8,0x6cc497];
function quad(g:Graphics,x0:number,y0:number,x1:number,y1:number,color:number,alpha=1){const a=iso(x0,y0),b=iso(x1,y0),c=iso(x1,y1),d=iso(x0,y1);g.poly([a.x,a.y,b.x,b.y,c.x,c.y,d.x,d.y]).fill({color,alpha});}
function line(g:Graphics,a:Point,e:Point,color:number,width:number){g.moveTo(a.x,a.y).lineTo(e.x,e.y).stroke({color,width});}
function paintRoad(x:number,y:number,r:()=>number,detail:boolean){
 // Curb lines where road meets pavement.
 if(!isRoad(x,y-1))line(ground,iso(x,y),iso(x+1,y),0xb3aed0,1.4);
 if(!isRoad(x-1,y))line(ground,iso(x,y),iso(x,y+1),0xb3aed0,1.4);
 if(!isRoad(x,y+1))line(ground,iso(x,y+1),iso(x+1,y+1),0xb3aed0,1.4);
 if(!isRoad(x+1,y))line(ground,iso(x+1,y),iso(x+1,y+1),0xb3aed0,1.4);
 const sh=roadShape(city,x,y);if(sh.cross||(!sh.alongX&&!sh.alongY))return;
 const alongX=sh.alongX,crossAt=(dx:number,dy:number)=>isRoad(x+dx,y+dy)&&roadShape(city,x+dx,y+dy).cross;
 if(alongX?crossAt(1,0)||crossAt(-1,0):crossAt(0,1)||crossAt(0,-1)){for(let k=0;k<4;k++){const t=.08+k*.24;alongX?quad(ground,x+.2,y+t,x+.8,y+t+.13,0xfdfbf5):quad(ground,x+t,y+.2,x+t+.13,y+.8,0xfdfbf5);}return;}
 // Centre dashes: mid-tile on a single lane, on the seam between lanes on a wide road.
 const lane=(dx:number,dy:number)=>{if(!isRoad(x+dx,y+dy))return false;const s=roadShape(city,x+dx,y+dy);return !s.cross&&(alongX?s.alongX:s.alongY);};
 const before=alongX?lane(0,-1):lane(-1,0),after=alongX?lane(0,1):lane(1,0);
 if(!before&&!after)line(ground,alongX?iso(x+.2,y+.5):iso(x+.5,y+.2),alongX?iso(x+.7,y+.5):iso(x+.5,y+.7),0xfdfbf5,2.2);
 else if(before)line(ground,alongX?iso(x+.2,y):iso(x,y+.2),alongX?iso(x+.7,y):iso(x,y+.7),0xfdfbf5,2.2);
 if(detail&&r()<.12){const q=iso(x+r(),y+r());ground.ellipse(q.x,q.y,2,1.1).fill(0xf0b83c);}
}
function paintGround(){
 if(devDirty)computeDev();
 ground.clear();const b=visibleBounds(),detail=camera.zoom>=.5;
 for(let y=b.y0;y<=b.y1;y++)for(let x=b.x0;x<=b.x1;x++){
  const i=y*128+x,road=city.roads[i],zone=city.zones[i],p=iso(x,y),pts=[p,iso(x+1,y),iso(x+1,y+1),iso(x,y+1)];
  const r=seeded(x*971+y*673+8),dist=Math.min(dev[i],Math.min(x,y,127-x,127-y));
  if(dist>=3){
   // Speckled dissolve: fewer, fainter grains further out.
   if(dist<7){const n=(7-dist)*(detail?9:4);for(let k=0;k<n;k++){const q=iso(x+r(),y+r());ground.circle(q.x,q.y,.8+r()*1.2).fill({color:r()<.15?CONFETTI[(r()*4)|0]:0xe9d9b4,alpha:.5-dist*.05});}}
   if(grid)ground.poly(pts.flatMap(t=>[t.x,t.y])).stroke({color:0xd9ccb0,width:.6,alpha:.5});
   continue;
  }
  const sidewalk=!road&&!zone&&(isRoad(x+1,y)||isRoad(x-1,y)||isRoad(x,y+1)||isRoad(x,y-1));
  ground.poly(pts.flatMap(t=>[t.x,t.y])).fill(road?0xd8d5e9:sidewalk?0xf1dfba:0xf6ead0);
  if(zone&&!road&&!city.cells[i]){
   // Empty zoned lot: soft tint with an inset outline.
   quad(ground,x,y,x+1,y+1,ZONE_COLOR[zone],.22);
   const q=[iso(x+.12,y+.12),iso(x+.88,y+.12),iso(x+.88,y+.88),iso(x+.12,y+.88)];ground.poly(q.flatMap(t=>[t.x,t.y])).stroke({color:ZONE_COLOR[zone],width:1.2,alpha:.7});
  }else if(dist===2&&!sidewalk&&!road){for(let k=0;k<10;k++){const q=iso(x+r(),y+r());ground.circle(q.x,q.y,1.4).fill({color:0xfbf7ee,alpha:.9});}}
  if(grid)ground.poly(pts.flatMap(t=>[t.x,t.y])).stroke({color:0xc9bfa5,width:.6,alpha:.6});
  if(layer==='traffic'){if(road){quad(ground,x,y,x+1,y+1,ramp(getAnalysis().traffic.flow[i]/LANE_CAPACITY/1.2,true),.8);continue;}}
  else if(layer!=='none'){const a=getAnalysis(),m=layer in a.coverage?a.coverage[layer as ServiceKind]:a[layer as 'landValue'|'happiness'|'pollution'|'noise'];quad(ground,x,y,x+1,y+1,ramp(m[i],BAD_HIGH.has(layer)),.62);if(road)continue;}
  if(road){paintRoad(x,y,r,detail);continue;}
  if(sidewalk&&detail){
   // Paving seams and fallen ginkgo leaves.
   line(ground,iso(x+.5,y),iso(x+.5,y+1),0xe2cc9f,.8);line(ground,iso(x,y+.5),iso(x+1,y+.5),0xe2cc9f,.8);
   for(let k=0,n=(r()*4)|0;k<n;k++){const q=iso(x+r(),y+r());ground.ellipse(q.x,q.y,2.2,1.3).fill(0xf2bb3e);}
   if(r()<.07&&!city.cells[i]&&!city.at(x-1,y)&&!city.at(x,y-1)&&!city.at(x-1,y-1))person(x+.5,y+.5,r);
  }else if(detail&&!zone){
   for(let k=0;k<3;k++)if(r()<.5){const q=iso(x+r(),y+r());ground.circle(q.x,q.y,1.1).fill({color:CONFETTI[(r()*4)|0],alpha:.75});}
  }
 }
}
// Bad → middling → good: rose, butter, mint.
function ramp(v:number,badHigh:boolean){const t=Math.max(0,Math.min(1,badHigh?1-v:v)),A=[0xe58a8a,0xf5d88a,0x6cc497],k=t<.5?0:1,u=t<.5?t*2:(t-.5)*2;const a=A[k],b=A[k+1],m=(s:number)=>Math.round(((a>>s)&255)*(1-u)+((b>>s)&255)*u);return m(16)<<16|m(8)<<8|m(0);}
const SHIRTS=[0xe8707c,0x5d7ad6,0x4fae8a,0xf0b545,0x9b7fd6];
function person(px:number,py:number,r:()=>number){
 const p=iso(px,py);ground.ellipse(p.x+2,p.y,4,1.6).fill({color:0x55508c,alpha:.18});
 ground.roundRect(p.x-2.4,p.y-9,4.8,9,1.5).fill(0x3d4068);
 ground.roundRect(p.x-3,p.y-16,6,8,2).fill(SHIRTS[(r()*5)|0]).stroke({color:INK,width:1});
 ground.circle(p.x,p.y-19,3).fill(0xf6d2b8).stroke({color:INK,width:1});
}
const artKey=(b:Building)=>[b.kind,b.w,b.d,b.floors,b.color,b.variant].join('/');
function updateObjects(){
 const b=visibleBounds();ordered=[];
 for(const entry of city.buildings.values())if(entry.x+entry.w>=b.x0&&entry.x<=b.x1&&entry.y+entry.d>=b.y0&&entry.y<=b.y1)ordered.push(entry);
 ordered.sort((a,b)=>(a.x+a.y+a.w+a.d)-(b.x+b.y+b.w+b.d)||a.x-b.x);
 const shown=new Set(ordered.map(b=>b.id));
 for(const [id,s]of sprites){const bb=city.buildings.get(id);if(!bb||artKey(bb)!==s.key){s.sprite.destroy();sprites.delete(id);}else s.sprite.visible=shown.has(id);}
 ordered.forEach((b,index)=>{let s=sprites.get(b.id);if(!s){const art=cache.get(b),o=iso(b.x,b.y);s={sprite:new Sprite(art.texture),key:artKey(b)};s.sprite.position.set(o.x+art.x,o.y+art.y);sprites.set(b.id,s);objects.addChild(s.sprite);}s.sprite.visible=true;objects.setChildIndex(s.sprite,index);});
}
function render(){objects.alpha=layer==='none'?1:layer==='traffic'?.6:.35;world.position.set(camera.x,camera.y);world.scale.set(camera.zoom);paintGround();updateObjects();paintHover();$('#zoom').textContent=Math.round(camera.zoom*100)+'%';updateHud();}
function screenWorld(x:number,y:number){return {x:(x-camera.x)/camera.zoom,y:(y-camera.y)/camera.zoom};}
function cell(x:number,y:number){const p=screenWorld(x,y),q=uniso(p.x,p.y);return {x:Math.floor(q.x),y:Math.floor(q.y)};}
const clampCell=(p:Point)=>({x:Math.max(0,Math.min(127,p.x)),y:Math.max(0,Math.min(127,p.y))});
function hitBuilding(x:number,y:number){const p=screenWorld(x,y);for(let i=ordered.length-1;i>=0;i--){const b=ordered[i],o=iso(b.x,b.y),lx=p.x-o.x,ly=p.y-o.y;
 if(b.kind==='tree'){if(Math.abs(lx)<24&&ly>-55&&ly<20)return b;continue;}
 const h=heightOf(b),w=b.w,d=b.d;
 const poly=[iso(0,0,h),iso(w,0,h),iso(w,0),iso(w,d),iso(0,d),iso(0,d,h)];let inside=false;
 for(let j=0,k=poly.length-1;j<poly.length;k=j++){const a=poly[j],v=poly[k];if((a.y>ly)!==(v.y>ly)&&lx<(v.x-a.x)*(ly-a.y)/(v.y-a.y)+a.x)inside=!inside;}
 if(inside)return b;
 }return undefined;}
// --- Tools -----------------------------------------------------------------
const rect=(a:Point,b:Point)=>({x0:Math.min(a.x,b.x),y0:Math.min(a.y,b.y),x1:Math.max(a.x,b.x),y1:Math.max(a.y,b.y)});
function roadPlan(a:Point,b:Point){
 const path=lPath(clampCell(a),clampCell(b)),fresh=path.filter(p=>!city.road(p.x,p.y));
 const blocked=path.some(p=>{const o=city.at(p.x,p.y);return o&&o.kind!=='tree';});
 const cost=fresh.length*ROAD_COST;return {path,fresh,blocked,cost,ok:!blocked&&cost<=sim.money&&fresh.length>0};
}
function buildRoad(a:Point,b:Point){
 const plan=roadPlan(a,b);
 if(plan.blocked)return status('道路被建筑挡住了，先拆除或换一条线。');
 if(!plan.fresh.length)return status('这里已经是道路了。');
 if(plan.cost>sim.money)return status(`资金不够：需要 ${yuan(plan.cost)}。`);
 for(const p of plan.fresh){const o=city.at(p.x,p.y);if(o)city.remove(o.id);const i=p.y*128+p.x;city.roads[i]=1;city.zones[i]=0;}
 sim.money-=plan.cost;status(`新铺 ${plan.fresh.length} 格道路，花费 ${yuan(plan.cost)}。`);
}
function paintZone(a:Point,b:Point,z:Zone){
 const r=rect(clampCell(a),clampCell(b));let n=0;
 for(let y=r.y0;y<=r.y1;y++)for(let x=r.x0;x<=r.x1;x++){const i=y*128+x,o=city.at(x,y);if(city.roads[i]||(o&&o.kind!=='tree'&&ZONE_OF[o.kind]!==z))continue;if(city.zones[i]!==z){city.zones[i]=z;n++;}}
 status(n?`划出 ${n} 格${['','住宅区','商业区','工业区'][z]}。道路 3 格内的空地会慢慢长出建筑。`:'没有可以划区的空地。');
}
function clearArea(a:Point,b:Point){
 const r=rect(clampCell(a),clampCell(b));let n=0;
 for(let y=r.y0;y<=r.y1;y++)for(let x=r.x0;x<=r.x1;x++){const i=y*128+x,o=city.at(x,y);if(o){city.remove(o.id);n++;}if(city.roads[i]||city.zones[i]){city.roads[i]=0;city.zones[i]=0;n++;}}
 status(n?'清理完成。留一点空白，新的想法会在这里发生。':'这里没有可以拆除的东西。');
}
function plantTree(p:Point){
 if(sim.money<TREE_COST)return status('资金不够种树了。');
 const t=city.place('tree',p.x,p.y,(p.x*7+p.y*3)%5===1?1:3,(p.x+p.y)%3);
 if(!t)return status('这里放不下一棵树。');sim.money-=TREE_COST;status('种下一棵银杏，周边地价会慢慢上升。');
}
function serviceSpot(p:Point){
 const free=city.canPlace(p.x,p.y,2,2);let road=false;
 for(let y=p.y-1;y<=p.y+2;y++)for(let x=p.x-1;x<=p.x+2;x++){const edge=(x===p.x-1||x===p.x+2)!==(y===p.y-1||y===p.y+2);if(edge&&city.road(x,y))road=true;}
 const cost=SERVICES[serviceKind].cost;return {free,road,cost,ok:free&&road&&cost<=sim.money};
}
function placeService(p:Point){
 const s=serviceSpot(p),info=SERVICES[serviceKind];
 if(!s.free)return status('这里放不下：需要 2×2 的空地。');
 if(!s.road)return status(`${info.label}需要临街，服务沿道路覆盖。`);
 if(!s.ok)return status(`资金不够：需要 ${yuan(info.cost)}。`);
 const b=city.place(serviceKind,p.x,p.y,SERVICE_COLOR[serviceKind]);if(!b)return;
 for(let y=p.y;y<p.y+2;y++)for(let x=p.x;x<p.x+2;x++)city.zones[y*128+x]=0;
 sim.money-=info.cost;status(`${info.label}建好了。${info.desc}。月维护 ${yuan(info.upkeep)}。`);
}
function selectService(k:ServiceKind){serviceKind=k;document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>{const on=b.dataset.service===k;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});$('#hint').textContent=`${SERVICES[k].desc} · 覆盖沿道路 ${SERVICES[k].radius} 格`;paintHover();}
document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>b.onclick=()=>{selectService(b.dataset.service as ServiceKind);if(tool!=='service')selectTool('service');});
$<HTMLSelectElement>('#layer').onchange=e=>{layer=(e.target as HTMLSelectElement).value as Layer;render();};
document.querySelectorAll<HTMLInputElement>('[data-tax]').forEach(i=>i.oninput=()=>{sim.taxes[i.dataset.tax as 'r'|'c'|'i']=Number(i.value);analysis=null;updateHud();if(layer!=='none')render();});
$<HTMLInputElement>('#budget').oninput=e=>{sim.budget=Number((e.target as HTMLInputElement).value)/100;analysis=null;updateHud();if(layer!=='none')render();};
let drag:{start:Point;end:Point}|null=null,picked:Building|undefined;
function paintHover(){overlay.clear();overlay.alpha=1;if(!hover)return;
 const tile=(x:number,y:number,c:number,a=.5)=>{const pts=[iso(x,y),iso(x+1,y),iso(x+1,y+1),iso(x,y+1)];overlay.poly(pts.flatMap(t=>[t.x,t.y])).fill({color:c,alpha:a}).stroke({color:INK,width:1,alpha:.35});};
 if(tool==='road'){const plan=drag?roadPlan(drag.start,drag.end):roadPlan(hover,hover);for(const p of plan.path)tile(p.x,p.y,plan.blocked||plan.cost>sim.money?0xdf9696:0x9e98d6,.55);return;}
 const z=ZONE_TOOL[tool];
 if(z||tool==='erase'){
  if(tool==='erase'&&!drag&&picked){const b=picked;for(let y=b.y;y<b.y+b.d;y++)for(let x=b.x;x<b.x+b.w;x++)tile(x,y,0xe5a6a2,.6);return;}
  const r=drag?rect(clampCell(drag.start),clampCell(drag.end)):rect(hover,hover);
  for(let y=r.y0;y<=r.y1;y++)for(let x=r.x0;x<=r.x1;x++)tile(x,y,z?ZONE_COLOR[z]:0xe5a6a2,.45);return;
 }
 if(tool==='service'){const ok=serviceSpot(hover).ok;for(let y=hover.y;y<hover.y+2;y++)for(let x=hover.x;x<hover.x+2;x++)tile(x,y,ok?0x82b5a1:0xdf9696,.55);return;}
 if(tool==='tree'){const ok=city.canPlace(hover.x,hover.y,1,1);tile(hover.x,hover.y,ok?0x82b5a1:0xdf9696,.55);}
}
function selectTool(t:Tool){tool=t;document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>{const active=b.dataset.tool===t;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 $('#selected').textContent=TOOL_INFO[t].desc;$('#hint').textContent=TOOL_INFO[t].hint;$('#services').hidden=t!=='service';if(t==='service')selectService(serviceKind);app.canvas.style.cursor=t==='select'?'grab':'crosshair';drag=null;paintHover();}
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>b.onclick=()=>selectTool(b.dataset.tool as Tool));
function changed(){devDirty=true;analysis=null;render();}
let down:{x:number;y:number;cx:number;cy:number;pan:boolean}|null=null,space=false,moved=false;
app.canvas.addEventListener('contextmenu',e=>e.preventDefault());
app.canvas.addEventListener('pointerdown',e=>{if(e.button>2)return;const pan=space||e.button!==0||tool==='select';down={x:e.clientX,y:e.clientY,cx:camera.x,cy:camera.y,pan};moved=false;app.canvas.setPointerCapture(e.pointerId);
 if(!pan&&(tool==='road'||tool==='erase'||ZONE_TOOL[tool])){const c=cell(e.clientX,e.clientY);drag={start:c,end:c};paintHover();}});
app.canvas.addEventListener('pointermove',e=>{if(down){const dx=e.clientX-down.x,dy=e.clientY-down.y;if(Math.hypot(dx,dy)>5)moved=true;if(down.pan){camera.x=down.cx+dx;camera.y=down.cy+dy;render();}}
 hover=cell(e.clientX,e.clientY);if(drag)drag.end=hover;picked=tool==='erase'?hitBuilding(e.clientX,e.clientY):undefined;paintHover();});
app.canvas.addEventListener('pointerup',e=>{if(!down)return;const pan=down.pan;down=null;if(pan)return;
 const c=cell(e.clientX,e.clientY),d=drag;drag=null;
 if(tool==='road'&&d)buildRoad(d.start,c);
 else if(ZONE_TOOL[tool]&&d)paintZone(d.start,c,ZONE_TOOL[tool]!);
 else if(tool==='erase'&&d){const b=!moved?hitBuilding(e.clientX,e.clientY):undefined;if(b){city.remove(b.id);status('拆除完成。');}else clearArea(d.start,c);}
 else if(tool==='tree'&&!moved)plantTree(c);
 else if(tool==='service'&&!moved)placeService(c);
 changed();});
app.canvas.addEventListener('pointercancel',()=>{down=null;drag=null;});app.canvas.addEventListener('pointerleave',()=>{if(!down){hover=null;paintHover();}});
function zoom(value:number,x=innerWidth/2,y=innerHeight/2){camera=zoomAt(camera,{x,y},Math.max(.3,Math.min(2.5,value)));render();}
app.canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(camera.zoom*Math.exp(-e.deltaY*.0012),e.clientX,e.clientY);},{passive:false});
function toggleGrid(){grid=!grid;const b=$('#grid');b.textContent=grid?'▦ 隐藏网格':'▦ 网格';b.setAttribute('aria-pressed',String(grid));paintGround();}
$('#grid').onclick=toggleGrid;
function home(){const z=Math.min(.82,Math.max(.35,(innerWidth-80)/1250));camera={x:innerWidth*.51,y:innerHeight*.50-2048*z,zoom:z};render();}
$('#reset').onclick=home;
$('#minus').onclick=()=>zoom(camera.zoom/1.2);$('#plus').onclick=()=>zoom(camera.zoom*1.2);
function setSpeed(s:number){speed=s;document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>{const on=Number(b.dataset.speed)===s;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});}
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>b.onclick=()=>setSpeed(Number(b.dataset.speed)));
function replaceCity(next:City,nextSim:SimState){city=next;sim=nextSim;analysis=null;vehicles.clear();for(const s of sprites.values())s.sprite.destroy();sprites.clear();devDirty=true;home();}
$('#stress').onclick=()=>{stress=!stress;replaceCity(createDemo(stress),freshSim(createDemo(stress)));$('#stress').textContent=stress?'返回示例街区':'载入密集测试城';status(stress?'已载入密集测试城。':'已返回银杏街区示例。');};
$('#new').onclick=()=>{const c=createEmpty();replaceCity(c,freshSim(c));selectTool('road');status('一片新的土地。先在大道边建一座水电站，再拖出第一条街吧。');};
$('#demo').onclick=()=>{const c=createDemo();replaceCity(c,freshSim(c));status('已返回银杏街区示例。');};
const snapshot=()=>({city:city.serialize(),sim:{...sim,demand:{...sim.demand}},savedAt:Date.now()});
$('#save').onclick=async()=>{try{await saveGame('slot1',snapshot());status(`已存档：${dateLabel(sim.day)}。`);}catch{status('存档失败：浏览器不允许写入本地存储。');}};
$('#load').onclick=async()=>{try{const g=(await loadGame('slot1'))??(await loadGame('auto'));if(!g)return status('还没有存档。');replaceCity(City.from(g.city),upgradeState(g.sim));status(`已读档：${dateLabel(g.sim.day)}。`);}catch{status('读档失败。');}};
const dialog=$<HTMLDialogElement>('#help-dialog');$('#help').onclick=()=>dialog.showModal();$('#close-help').onclick=()=>dialog.close();
window.addEventListener('keydown',e=>{if(dialog.open)return;if(e.code==='Space'){space=true;e.preventDefault();}if(e.key==='Escape')selectTool('select');const k=e.key.toLowerCase();if(k==='g')toggleGrid();if(k==='p')setSpeed(speed?0:1);const n=Number(e.key);if(n>=1&&n<=TOOLS.length)selectTool(TOOLS[n-1]);});
window.addEventListener('keyup',e=>{if(e.code==='Space')space=false;});window.addEventListener('blur',()=>{space=false;down=null;drag=null;});
let lastWidth=innerWidth,lastHeight=innerHeight;window.addEventListener('resize',()=>{camera.x+=(innerWidth-lastWidth)/2;camera.y+=(innerHeight-lastHeight)/2;lastWidth=innerWidth;lastHeight=innerHeight;render();});
// Fixed-step simulation clock: one in-game day per DAY_MS[speed].
const DAY_MS=[Infinity,500,250,120];let acc=0;
let frames:number[]=[];app.ticker.add(t=>{
 frames.push(t.elapsedMS);if(frames.length>300)frames.shift();
 if(frames.length%30===0){const avg=frames.reduce((a,b)=>a+b,0)/frames.length;$('#perf').textContent=`${Math.round(1000/avg)} FPS · ${ordered.length} 可见物件 · ${cache.size} 缓存纹理`;}
 vehicles.update(city,speed?getAnalysis().traffic:null,Math.min(t.elapsedMS,100)/1000,[0,1,1.5,2][speed]);
 if(!speed||stress){acc=0;return;}
 acc+=Math.min(t.elapsedMS,250);if(acc<DAY_MS[speed])return;acc-=DAY_MS[speed];
 const r=step(city,sim);analysis=r.analysis;
 if(r.grown.length||r.upgraded.length||r.removed.length){devDirty=true;render();}else updateHud();
 if(r.monthEnd)saveGame('auto',snapshot()).catch(()=>{});
});
// Read-only diagnostics used by manual/browser acceptance checks.
Object.defineProperty(window,'dreamcity',{get:()=>({buildings:city.buildings.size,visible:ordered.length,textures:cache.size,camera:{...camera},frames:[...frames],mapSize:128,stress,tool,cars:vehicles.count,sim:{...sim}})});
home();selectTool('select');
