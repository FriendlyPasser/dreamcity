import { Application, Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { City, createDemo, createEmpty, iso, uniso, zoomAt, seeded, lPath, roadShape, ZONE_OF, SERVICE_KINDS, SERVICE_COLOR, type Building, type Point, type Zone, type ServiceKind } from './core';
import { ArtCache, artKey, heightOf, INK, mix } from './art';
import { newState, upgradeState, step, census, computeDemand, analyze, dateLabel, ROAD_COST, TREE_COST, SERVICES, type SimState, type Analysis } from './sim';
import { saveGame, loadGame } from './save';
import { Vehicles } from './vehicles';
import { LANE_CAPACITY } from './traffic';
import { seasonOf, clockLabel, DAY_SECONDS, SEASON_LABEL, WEATHER_LABEL, type Season, type Weather } from './seasons';
import { Ambience } from './ambience';
import { Sound } from './audio';
import { MILESTONES, TUTORIAL, UNLOCK_LABEL, counts, isUnlocked, levelFor, unlockLevel, type Milestone } from './progress';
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
 <header class="topbar"><div class="top-actions"><div class="hud" role="group" aria-label="城市概况"><span title="人口">居民 <b id="pop">0</b></span><span title="资金">资金 <b id="money">0</b></span><span id="date" class="date"></span><span id="clock" class="clock" title="时间 · 季节 · 天气"></span>
 <div class="speeds" role="group" aria-label="游戏速度">${['⏸','▶','▶▶','▶▶▶'].map((s,i)=>`<button data-speed="${i}" aria-label="${['暂停','一倍速','二倍速','三倍速'][i]}" aria-pressed="${i===1}" class="${i===1?'active':''}">${s}</button>`).join('')}</div></div><button id="sound" aria-label="声音" aria-pressed="true">♪</button><button id="help" aria-label="操作说明">?</button></div></header>
 <aside class="inspector"><div class="panel-title">城市手记 <span>M4</span></div>
 <div class="milestone"><div><b id="ms-name"></b><span id="ms-line"></span></div><div class="ms-bar"><i id="ms-fill"></i></div><small id="ms-next"></small></div>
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
 <div class="row"><button id="daynight" class="text-button" aria-pressed="true">☾ 昼夜交替</button><button id="guide-again" class="text-button">✎ 新手引导</button></div>
 <details><summary>性能观测</summary><p id="perf">正在测量…</p><button id="stress" class="text-button">载入密集测试城</button><p>切换城市会替换当前未存档的进度。</p></details></aside>
 <section id="guide" hidden aria-live="polite"><div class="guide-head"><span id="guide-step"></span><button id="guide-skip" aria-label="跳过引导">跳过</button></div><b id="guide-title"></b><p id="guide-body"></p></section>
 <div id="banner" role="status" hidden><small>里程碑</small><b id="banner-name"></b><span id="banner-line"></span><em id="banner-reward"></em></div>
 <div id="toast" role="status">欢迎来到银杏街区。铺路、划区，看城市慢慢长大。</div>
 <nav class="toolbar" aria-label="建造工具"><div class="tool-group">${TOOLS.map((k,i)=>`<button data-tool="${k}" class="tool" aria-pressed="false"><span class="tool-icon">${TOOL_INFO[k].icon}</span><span>${TOOL_INFO[k].label}</span><kbd>${i+1}</kbd></button>`).join('')}</div></nav>
 <footer><span><i></i> 慢慢来，城市会长大。</span><div class="zoom-controls"><button id="minus" aria-label="缩小">−</button><span id="zoom">100%</span><button id="plus" aria-label="放大">+</button></div><span class="footer-right">程序绘制 · 每一栋都不一样</span></footer>
 <dialog id="help-dialog"><h2>欢迎来到梦城</h2><p>新城市先在大道边建一座「水电站」（公共工具），没有水电的分区不会生长。然后用「道路」拖出街道，用住宅、商业、工业刷子框选道路两侧 3 格内的空地。</p><p>派出所、消防站、小学、诊所、公园沿道路网覆盖周边，覆盖越好地价和满意度越高；工业带来污染和噪音。满意度低时居民会搬走，长期空置的建筑会被废弃。右侧「信息图层」可查看地价、污染、噪音、满意度和各设施覆盖。</p><p>「财政」里可调住宅、商业、工业税率和服务预算：加税增加收入但压低需求和满意度，预算影响覆盖半径和维护费。每月按税收结算。</p><p>居民达到 50、150、400、1000、2000 人时到达新的里程碑，解锁派出所与消防站、小学与诊所、4 层以上的公寓，并获得一笔建设奖励。</p><p>浏览工具拖动画面；其他工具下按住空格、右键或中键拖动。滚轮缩放。数字 1–8 切换工具，P 暂停，G 网格，M 静音，Esc 浏览。每月自动存档。</p><button id="close-help">开始建造</button></dialog>
 <dialog id="welcome"><h2>欢迎来到梦城</h2><p>一座慢慢长大的小城：铺路、划区、建公共设施，居民会自己搬来。秋天银杏会变黄，傍晚窗户一扇扇亮起来。</p><div class="welcome-actions"><button id="start-guided">从一片空地开始 <small>带新手引导</small></button><button id="start-demo">先逛逛银杏街区 <small>已经建好的示例</small></button></div></dialog>`;
const sound=new Sound();
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
const app=new Application();await app.init({resizeTo:window,backgroundAlpha:0,antialias:true,resolution:Math.min(devicePixelRatio,2),autoDensity:true});
$('#scene').appendChild(app.canvas);
// Cars sit between ground and buildings: buildings never stand on roads, so only shadows (correctly) fall over them.
// Lamp light pools sit on the ground untinted, so they glow when the scene darkens; fx (birds, leaves, cloud shadows) floats above the city; sky (rain, snow) is in screen space.
const world=new Container(),ground=new Graphics(),lamps=new Graphics(),cars=new Graphics(),objects=new Container(),fx=new Graphics(),overlay=new Graphics(),sky=new Graphics();world.addChild(ground,lamps,cars,objects,fx,overlay);
const vehicles=new Vehicles(cars),ambience=new Ambience(fx,sky);app.stage.addChild(world,sky);
const cache=new ArtCache(app);
let city=createDemo(),sim:SimState=freshSim(city),tool:Tool='select',grid=false,hover:Point|null=null,speed=1,stress=false;
let serviceKind:ServiceKind='utility',layer:Layer='none',analysis:Analysis|null=null;
// Analysis feeds the info layers; recomputed lazily after edits, refreshed for free by each sim step.
function getAnalysis(){if(!analysis)analysis=analyze(city,sim);return analysis;}
let camera={x:innerWidth*.5,y:innerHeight*.52-2048,zoom:1};
type Shown={sprite:Sprite;flag:Sprite|null;flags:Texture[]|null;lit:Sprite|null;key:string};
const sprites=new Map<number,Shown>();let ordered:Building[]=[];
let season:Season=seasonOf(0),tint=0xffffff,night=0;
function freshSim(c:City){const s=newState(7),k=census(c);s.demand=computeDemand(k,s.taxes,s.happiness);s.pop=k.pop;s.jobs=k.cJobs+k.iJobs;s.milestone=levelFor(s.pop);return s;}
const status=(s:string)=>{$('#toast').textContent=s;};
const fail=(s:string)=>{status(s);sound.error();};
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
 const m=MILESTONES[sim.milestone],next=MILESTONES[sim.milestone+1];
 $('#ms-name').textContent=m.name;$('#ms-line').textContent=m.line;
 $('#ms-fill').style.width=next?`${Math.min(100,(sim.pop-m.pop)/(next.pop-m.pop)*100)}%`:'100%';
 $('#ms-next').textContent=next?`下一站「${next.name}」· 居民 ${sim.pop} / ${next.pop}${next.unlocks.length?` · 解锁${next.unlocks.map(u=>UNLOCK_LABEL[u]).join('、')}`:''}`:'所有里程碑都达成了。';
 updateGuide();
}
// Tutorial card: advance through every step already done, then point at the tool for the next one.
function updateGuide(){
 const card=$('#guide');document.querySelectorAll('.guide-pulse').forEach(e=>e.classList.remove('guide-pulse'));
 if(sim.tutorial<0||sim.tutorial>=TUTORIAL.length){card.hidden=true;return;}
 const k=counts(city);let moved=false;
 while(sim.tutorial<TUTORIAL.length&&TUTORIAL[sim.tutorial].done(k,sim)){sim.tutorial++;moved=true;}
 if(moved)sound.coin();
 if(sim.tutorial>=TUTORIAL.length){card.hidden=true;sim.tutorial=-1;status('引导完成。剩下的，就按你喜欢的样子慢慢建吧。');return;}
 const t=TUTORIAL[sim.tutorial];card.hidden=false;
 $('#guide-step').textContent=`新手引导 ${sim.tutorial+1} / ${TUTORIAL.length}`;$('#guide-title').textContent=t.title;$('#guide-body').textContent=t.body;
 if(t.tool!=='select')document.querySelector(`[data-tool="${t.tool}"]`)?.classList.add('guide-pulse');
 if(t.service)document.querySelector(`[data-service="${t.service}"]`)?.classList.add('guide-pulse');
 if(t.waitForTime&&!speed)document.querySelector('[data-speed="1"]')?.classList.add('guide-pulse');
}
function refreshUnlocks(){
 document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>{const k=b.dataset.service as ServiceKind,open=isUnlocked(sim.milestone,k);b.disabled=!open;b.classList.toggle('locked',!open);
  b.querySelector('span')!.textContent=open?`¥${SERVICES[k].cost.toLocaleString('zh-CN')} · 月 ¥${SERVICES[k].upkeep}`:`居民 ${MILESTONES[unlockLevel(k)].pop} 解锁`;});
}
let bannerTimer=0;
function celebrate(m:Milestone){
 $('#banner-name').textContent=m.name;$('#banner-line').textContent=m.line;
 $('#banner-reward').textContent=[m.reward?`奖励 ${yuan(m.reward)}`:'',m.unlocks.length?`解锁 ${m.unlocks.map(u=>UNLOCK_LABEL[u]).join('、')}`:''].filter(Boolean).join(' · ');
 const b=$('#banner');b.hidden=false;b.classList.remove('show');void b.offsetWidth;b.classList.add('show');clearTimeout(bannerTimer);bannerTimer=window.setTimeout(()=>{b.hidden=true;},6000);
 sound.milestone();refreshUnlocks();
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
// Ground litter and tones by season: petals, a few green leaves, ginkgo gold, snow.
const LITTER:Record<Season,{color:number;n:number;ground:number;walk:number}>={
 spring:{color:0xf6b9cb,n:3,ground:0xf6ead0,walk:0xf1dfba},summer:{color:0x9ad47f,n:1,ground:0xf4ead0,walk:0xf1dfba},
 autumn:{color:0xf2bb3e,n:4,ground:0xf6ead0,walk:0xf1dfba},winter:{color:0xfdfcf8,n:4,ground:0xf3efe6,walk:0xeee7d8},
};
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
 // Street lamps every four tiles along the curb; their pools show at night.
 const lamp=(px:number,py:number)=>{const q=iso(px,py);lamps.ellipse(q.x,q.y,26,13).fill({color:0xffe2a0,alpha:.22});lamps.ellipse(q.x,q.y,13,6.5).fill({color:0xfff0c4,alpha:.35});};
 if(sh.alongX){if(!isRoad(x,y-1)&&x%4===0)lamp(x+.5,y+.2);if(!isRoad(x,y+1)&&x%4===2)lamp(x+.5,y+.8);}
 else{if(!isRoad(x-1,y)&&y%4===0)lamp(x+.2,y+.5);if(!isRoad(x+1,y)&&y%4===2)lamp(x+.8,y+.5);}
 const alongX=sh.alongX,crossAt=(dx:number,dy:number)=>isRoad(x+dx,y+dy)&&roadShape(city,x+dx,y+dy).cross;
 if(alongX?crossAt(1,0)||crossAt(-1,0):crossAt(0,1)||crossAt(0,-1)){for(let k=0;k<4;k++){const t=.08+k*.24;alongX?quad(ground,x+.2,y+t,x+.8,y+t+.13,0xfdfbf5):quad(ground,x+t,y+.2,x+t+.13,y+.8,0xfdfbf5);}return;}
 // Centre dashes: mid-tile on a single lane, on the seam between lanes on a wide road.
 const lane=(dx:number,dy:number)=>{if(!isRoad(x+dx,y+dy))return false;const s=roadShape(city,x+dx,y+dy);return !s.cross&&(alongX?s.alongX:s.alongY);};
 const before=alongX?lane(0,-1):lane(-1,0),after=alongX?lane(0,1):lane(1,0);
 if(!before&&!after)line(ground,alongX?iso(x+.2,y+.5):iso(x+.5,y+.2),alongX?iso(x+.7,y+.5):iso(x+.5,y+.7),0xfdfbf5,2.2);
 else if(before)line(ground,alongX?iso(x+.2,y):iso(x,y+.2),alongX?iso(x+.7,y):iso(x,y+.7),0xfdfbf5,2.2);
 if(detail&&r()<.03*LITTER[season].n){const q=iso(x+r(),y+r());ground.ellipse(q.x,q.y,2,1.1).fill(LITTER[season].color);}
}
function paintGround(){
 if(devDirty)computeDev();
 ground.clear();lamps.clear();const b=visibleBounds(),detail=camera.zoom>=.5,L=LITTER[season];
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
  ground.poly(pts.flatMap(t=>[t.x,t.y])).fill(road?0xd8d5e9:sidewalk?L.walk:L.ground);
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
   for(let k=0,n=(r()*L.n)|0;k<n;k++){const q=iso(x+r(),y+r());ground.ellipse(q.x,q.y,2.2,1.3).fill(L.color);}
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
// Visible buildings back to front; each may carry a bunting sprite and a night-window sprite drawn right above it.
function updateObjects(){
 const b=visibleBounds();ordered=[];
 for(const entry of city.buildings.values())if(entry.x+entry.w>=b.x0&&entry.x<=b.x1&&entry.y+entry.d>=b.y0&&entry.y<=b.y1)ordered.push(entry);
 ordered.sort((a,b)=>(a.x+a.y+a.w+a.d)-(b.x+b.y+b.w+b.d)||a.x-b.x);
 for(const [id,s]of sprites){const bb=city.buildings.get(id);if(!bb||artKey(bb,season)!==s.key){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();sprites.delete(id);}}
 const list:Sprite[]=[];
 for(const bd of ordered){
  let s=sprites.get(bd.id);const o=iso(bd.x,bd.y);
  if(!s){const art=cache.get(bd,season);s={sprite:new Sprite(art.texture),flag:null,flags:null,lit:null,key:artKey(bd,season)};s.sprite.position.set(o.x+art.x,o.y+art.y);
   if(art.flags){s.flags=[art.flags[0].texture,art.flags[1].texture];s.flag=new Sprite(s.flags[0]);s.flag.position.set(o.x+art.flags[0].x,o.y+art.flags[0].y);}sprites.set(bd.id,s);}
  if(!s.lit&&night>0){const lit=cache.lit(bd,season);if(lit){s.lit=new Sprite(lit.texture);s.lit.position.set(o.x+lit.x,o.y+lit.y);}}
  list.push(s.sprite);if(s.flag)list.push(s.flag);if(s.lit)list.push(s.lit);
 }
 objects.removeChildren();if(list.length)objects.addChild(...list);
 applyLight();
}
// Per-frame light: tint the daytime art, fade lit windows in by night, flutter bunting when zoomed in.
let litShown=false;
function applyLight(){
 ground.tint=tint;cars.tint=tint;fx.tint=tint;lamps.alpha=night;
 const flutter=camera.zoom>=.45,now=performance.now()/1000;
 for(const bd of ordered){const s=sprites.get(bd.id);if(!s)continue;s.sprite.tint=tint;
  if(s.flag){s.flag.tint=tint;const f=flutter?((now*2.2+bd.id*.37)|0)%2:0;if(s.flag.texture!==s.flags![f])s.flag.texture=s.flags![f];}
  if(s.lit)s.lit.alpha=night;}
}
const SCENE=[0xfdfaf3,0xf7f2e6],hexs=(n:number)=>'#'+n.toString(16).padStart(6,'0');
const mul=(a:number,b:number)=>{const m=(s:number)=>Math.round(((a>>s)&255)*((b>>s)&255)/255);return m(16)<<16|m(8)<<8|m(0);};
let sceneTint=-1;
function paintSky(){if(sceneTint===tint)return;sceneTint=tint;$('#scene').style.background=`radial-gradient(ellipse at 52% 53%,${hexs(mul(SCENE[0],tint))} 0,${hexs(mul(SCENE[1],mix(tint,0xffffff,.1)))} 75%)`;}
function render(){paintSky();objects.alpha=layer==='none'?1:layer==='traffic'?.6:.35;world.position.set(camera.x,camera.y);world.scale.set(camera.zoom);paintGround();updateObjects();paintHover();$('#zoom').textContent=Math.round(camera.zoom*100)+'%';updateHud();}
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
 if(plan.blocked)return fail('道路被建筑挡住了，先拆除或换一条线。');
 if(!plan.fresh.length)return status('这里已经是道路了。');
 if(plan.cost>sim.money)return fail(`资金不够：需要 ${yuan(plan.cost)}。`);
 for(const p of plan.fresh){const o=city.at(p.x,p.y);if(o)city.remove(o.id);const i=p.y*128+p.x;city.roads[i]=1;city.zones[i]=0;}
 sim.money-=plan.cost;sound.road(plan.fresh.length);status(`新铺 ${plan.fresh.length} 格道路，花费 ${yuan(plan.cost)}。`);
}
function paintZone(a:Point,b:Point,z:Zone){
 const r=rect(clampCell(a),clampCell(b));let n=0;
 for(let y=r.y0;y<=r.y1;y++)for(let x=r.x0;x<=r.x1;x++){const i=y*128+x,o=city.at(x,y);if(city.roads[i]||(o&&o.kind!=='tree'&&ZONE_OF[o.kind]!==z))continue;if(city.zones[i]!==z){city.zones[i]=z;n++;}}
 if(n)sound.zone();
 status(n?`划出 ${n} 格${['','住宅区','商业区','工业区'][z]}。道路 3 格内的空地会慢慢长出建筑。`:'没有可以划区的空地。');
}
function clearArea(a:Point,b:Point){
 const r=rect(clampCell(a),clampCell(b));let n=0;
 for(let y=r.y0;y<=r.y1;y++)for(let x=r.x0;x<=r.x1;x++){const i=y*128+x,o=city.at(x,y);if(o){city.remove(o.id);n++;}if(city.roads[i]||city.zones[i]){city.roads[i]=0;city.zones[i]=0;n++;}}
 if(n)sound.demolish();
 status(n?'清理完成。留一点空白，新的想法会在这里发生。':'这里没有可以拆除的东西。');
}
function plantTree(p:Point){
 if(sim.money<TREE_COST)return fail('资金不够种树了。');
 const t=city.place('tree',p.x,p.y,(p.x*7+p.y*3)%5===1?1:3,(p.x+p.y)%3);
 if(!t)return fail('这里放不下一棵树。');sim.money-=TREE_COST;sound.plant();status('种下一棵银杏，周边地价会慢慢上升。');
}
function serviceSpot(p:Point){
 const free=city.canPlace(p.x,p.y,2,2);let road=false;
 for(let y=p.y-1;y<=p.y+2;y++)for(let x=p.x-1;x<=p.x+2;x++){const edge=(x===p.x-1||x===p.x+2)!==(y===p.y-1||y===p.y+2);if(edge&&city.road(x,y))road=true;}
 const cost=SERVICES[serviceKind].cost;return {free,road,cost,ok:free&&road&&cost<=sim.money&&isUnlocked(sim.milestone,serviceKind)};
}
function placeService(p:Point){
 const s=serviceSpot(p),info=SERVICES[serviceKind];
 if(!isUnlocked(sim.milestone,serviceKind))return fail(`${info.label}在居民达到 ${MILESTONES[unlockLevel(serviceKind)].pop} 人时解锁。`);
 if(!s.free)return fail('这里放不下：需要 2×2 的空地。');
 if(!s.road)return fail(`${info.label}需要临街，服务沿道路覆盖。`);
 if(!s.ok)return fail(`资金不够：需要 ${yuan(info.cost)}。`);
 const b=city.place(serviceKind,p.x,p.y,SERVICE_COLOR[serviceKind]);if(!b)return;
 for(let y=p.y;y<p.y+2;y++)for(let x=p.x;x<p.x+2;x++)city.zones[y*128+x]=0;
 sim.money-=info.cost;sound.build();status(`${info.label}建好了。${info.desc}。月维护 ${yuan(info.upkeep)}。`);
}
function selectService(k:ServiceKind){serviceKind=k;document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>{const on=b.dataset.service===k;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});$('#hint').textContent=`${SERVICES[k].desc} · 覆盖沿道路 ${SERVICES[k].radius} 格`;paintHover();}
document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>b.onclick=()=>{sound.click();selectService(b.dataset.service as ServiceKind);if(tool!=='service')selectTool('service');});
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
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>b.onclick=()=>{sound.tool();selectTool(b.dataset.tool as Tool);});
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
 else if(tool==='erase'&&d){const b=!moved?hitBuilding(e.clientX,e.clientY):undefined;if(b){city.remove(b.id);sound.demolish();status('拆除完成。');}else clearArea(d.start,c);}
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
function setSpeed(s:number){speed=s;updateGuide();document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>{const on=Number(b.dataset.speed)===s;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});}
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>b.onclick=()=>setSpeed(Number(b.dataset.speed)));
function replaceCity(next:City,nextSim:SimState){city=next;sim=nextSim;analysis=null;vehicles.clear();ambience.reset();for(const s of sprites.values()){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();}sprites.clear();season=seasonOf(sim.day);devDirty=true;refreshUnlocks();home();}
$('#stress').onclick=()=>{stress=!stress;replaceCity(createDemo(stress),freshSim(createDemo(stress)));$('#stress').textContent=stress?'返回示例街区':'载入密集测试城';status(stress?'已载入密集测试城。':'已返回银杏街区示例。');};
function newCity(guided:boolean){const c=createEmpty(),s=freshSim(c);s.tutorial=guided?0:-1;replaceCity(c,s);selectTool(guided?'service':'road');if(guided)selectService('utility');status('一片新的土地。先在大道边建一座水电站，再拖出第一条街吧。');}
$('#new').onclick=()=>newCity(true);
$('#guide-skip').onclick=()=>{sim.tutorial=-1;updateGuide();status('已跳过引导。随时可以在右侧面板重新打开。');};
$('#guide-again').onclick=()=>{if(sim.tutorial>=0)return;sim.tutorial=0;updateGuide();status('新手引导已打开，已完成的步骤会自动跳过。');};
$('#demo').onclick=()=>{const c=createDemo();replaceCity(c,freshSim(c));status('已返回银杏街区示例。');};
const snapshot=()=>({city:city.serialize(),sim:{...sim,demand:{...sim.demand}},savedAt:Date.now()});
$('#save').onclick=async()=>{try{await saveGame('slot1',snapshot());status(`已存档：${dateLabel(sim.day)}。`);}catch{status('存档失败：浏览器不允许写入本地存储。');}};
$('#load').onclick=async()=>{try{const g=(await loadGame('slot1'))??(await loadGame('auto'));if(!g)return status('还没有存档。');replaceCity(City.from(g.city),upgradeState(g.sim));status(`已读档：${dateLabel(g.sim.day)}。`);}catch{status('读档失败。');}};
const dialog=$<HTMLDialogElement>('#help-dialog');$('#help').onclick=()=>dialog.showModal();$('#close-help').onclick=()=>dialog.close();
// First visit: choose a guided empty map or the finished demo.
const welcome=$<HTMLDialogElement>('#welcome');
const welcomed=()=>{localStorage.setItem('dreamcity.welcomed','1');welcome.close();sound.start();};
$('#start-guided').onclick=()=>{welcomed();newCity(true);};$('#start-demo').onclick=()=>{welcomed();status('欢迎来到银杏街区。铺路、划区，看城市慢慢长大。');};
welcome.addEventListener('cancel',()=>localStorage.setItem('dreamcity.welcomed','1'));
// Audio can only start after a user gesture.
window.addEventListener('pointerdown',()=>sound.start(),{capture:true});
function toggleSound(){sound.start();sound.setMuted(!sound.muted);const b=$('#sound');b.classList.toggle('muted',sound.muted);b.setAttribute('aria-pressed',String(!sound.muted));status(sound.muted?'已静音。':'声音已打开。');}
$('#sound').onclick=toggleSound;$('#sound').classList.toggle('muted',sound.muted);$('#sound').setAttribute('aria-pressed',String(!sound.muted));
function setAlwaysDay(on:boolean){ambience.alwaysDay=on;localStorage.setItem('dreamcity.alwaysDay',on?'1':'0');const b=$('#daynight');b.textContent=on?'☀ 一直白天':'☾ 昼夜交替';b.setAttribute('aria-pressed',String(!on));}
$('#daynight').onclick=()=>setAlwaysDay(!ambience.alwaysDay);setAlwaysDay(localStorage.getItem('dreamcity.alwaysDay')==='1');
window.addEventListener('keydown',e=>{if(dialog.open||welcome.open)return;if(e.key.toLowerCase()==='m')toggleSound();if(e.code==='Space'){space=true;e.preventDefault();}if(e.key==='Escape')selectTool('select');const k=e.key.toLowerCase();if(k==='g')toggleGrid();if(k==='p')setSpeed(speed?0:1);const n=Number(e.key);if(n>=1&&n<=TOOLS.length)selectTool(TOOLS[n-1]);});
window.addEventListener('keyup',e=>{if(e.code==='Space')space=false;});window.addEventListener('blur',()=>{space=false;down=null;drag=null;});
let lastWidth=innerWidth,lastHeight=innerHeight;window.addEventListener('resize',()=>{camera.x+=(innerWidth-lastWidth)/2;camera.y+=(innerHeight-lastHeight)/2;lastWidth=innerWidth;lastHeight=innerHeight;render();});
// Fixed-step simulation clock: one in-game day per DAY_MS[speed].
const DAY_MS=[Infinity,500,250,120];let acc=0;
let frames:number[]=[];app.ticker.add(t=>{
 frames.push(t.elapsedMS);if(frames.length>300)frames.shift();
 if(frames.length%30===0){const avg=frames.reduce((a,b)=>a+b,0)/frames.length;$('#perf').textContent=`${Math.round(1000/avg)} FPS · ${ordered.length} 可见物件 · ${cache.size} 缓存纹理`;}
 const dt=Math.min(t.elapsedMS,100)/1000;
 vehicles.update(city,speed?getAnalysis().traffic:null,dt,[0,1,1.5,2][speed]);
 ambientFrame(dt);
 if(!speed||stress){acc=0;return;}
 acc+=Math.min(t.elapsedMS,250);if(acc<DAY_MS[speed])return;acc-=DAY_MS[speed];
 const r=step(city,sim);analysis=r.analysis;
 if(r.grown.length)sound.grow();
 for(const m of r.milestones)celebrate(m);
 if(seasonOf(sim.day)!==season){season=seasonOf(sim.day);devDirty=true;render();status(`${SEASON_LABEL[season]}天到了。`);}
 else if(r.grown.length||r.upgraded.length||r.removed.length){devDirty=true;render();}else updateHud();
 if(r.monthEnd){saveGame('auto',snapshot()).catch(()=>{});if(sim.lastIncome>sim.lastUpkeep)sound.coin();}
});
// Light, weather and particles. The clock runs whenever the game is unpaused.
let clockText='';
function ambientFrame(dt:number){
 const tl=screenWorld(0,0),br=screenWorld(innerWidth,innerHeight),trees:{x:number;y:number;ginkgo:boolean}[]=[];
 if(camera.zoom>=.45)for(const b of ordered)if(b.kind==='tree'){const p=iso(b.x,b.y);trees.push({x:p.x,y:p.y,ginkgo:b.color===3});}
 ambience.update(dt,speed>0,{world:{x0:tl.x,y0:tl.y,x1:br.x,y1:br.y},screen:{w:innerWidth,h:innerHeight},zoom:camera.zoom,season,trees});
 const l=ambience.light;tint=l.tint;night=l.night;
 if(night>0&&!litShown){litShown=true;updateObjects();}
 applyLight();paintSky();
 sound.ambient({night,rain:ambience.mix.rain,traffic:speed?getAnalysis().traffic.commuters:0,running:speed>0});
 const text=`${night>.5?'☾':ambience.mix.rain>.5?'☂':ambience.mix.snow>.5?'❄':'☀'} ${clockLabel(ambience.time)} · ${SEASON_LABEL[season]} · ${WEATHER_LABEL[ambience.weather]}`;
 if(text!==clockText){clockText=text;$('#clock').textContent=text;}
}
// Read-only diagnostics used by manual/browser acceptance checks.
Object.defineProperty(window,'dreamcity',{get:()=>({buildings:city.buildings.size,visible:ordered.length,textures:cache.size,camera:{...camera},frames:[...frames],mapSize:128,stress,tool,cars:vehicles.count,sim:{...sim},
 season,time:ambience.time,night,tint,weather:ambience.weather,weatherMix:{...ambience.mix},muted:sound.muted,lit:[...sprites.values()].filter(s=>s.lit).length,
 // Test hooks for acceptance checks: jump the visual clock or force a season repaint.
 setTime:(t:number)=>{ambience.clock=Math.floor(ambience.clock/DAY_SECONDS)*DAY_SECONDS+t*DAY_SECONDS;},setDay:(d:number)=>{sim.day=d;season=seasonOf(d);changed();},setWeather:(w:Weather|null)=>{ambience.forced=w;}})});
refreshUnlocks();home();selectTool('select');
if(!localStorage.getItem('dreamcity.welcomed'))welcome.showModal();
