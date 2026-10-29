import { Application, Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { City, createDemo, createEmpty, iso, uniso, zoomAt, seeded, roadShape, SERVICE_KINDS, CHUNK, MAP_SIZE, specs, ZONE_OF, isService, type Building, type Point, type Zone, type ServiceKind } from './core';
import { ArtCache, artKey, heightOf, INK, mix } from './art';
import { newState, upgradeState, census, computeDemand, dateLabel, ROAD_COST, TREE_COST, SERVICES, serviceCoverage, type SimState, type Analysis } from './sim';
import { applyEdit, clampCell as clampTo, rect, roadPlan as planRoad, serviceSpot as spotFor, beginUndo, finishUndo, UNDO_DEPTH, type Edit, type EditResult, type UndoRecord } from './edits';
import { roadCostTag, zoneCostTag, eraseCostTag, serviceCostTag, treeCostTag, inspectBuilding, formatBuildingCard, safetyLabel, mergePreview, collectProblems, summarizeProblems, explainDemand, type Problem } from './inspect';
import type { Snapshot, ToHost } from './simhost';
import { saveGame, loadGame, AUTO_SLOT, SAFETY_SLOT } from './save';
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
const LAYER_ICON:Record<Layer,string>={none:'○',traffic:'⇄',landValue:'◇',happiness:'♥',pollution:'☁',noise:'♪',utility:'⚡',police:'盾',fire:'火',school:'文',clinic:'十字',park:'♣'};
const BAD_HIGH=new Set<Layer>(['pollution','noise','traffic']);
document.querySelector<HTMLDivElement>('#app')!.innerHTML=`
 <main id="scene" aria-label="等距城市画布"></main>
 <header class="topbar"><div class="top-actions"><div class="hud" role="group" aria-label="城市概况"><span title="人口">居民 <b id="pop">0</b></span><span title="资金">资金 <b id="money">0</b></span><span id="date" class="date"></span><span id="clock" class="clock" title="时间 · 季节 · 天气"></span>
 <div class="speeds" role="group" aria-label="游戏速度">${['⏸','▶','▶▶','▶▶▶'].map((s,i)=>`<button data-speed="${i}" aria-label="${['暂停','一倍速','二倍速','三倍速'][i]}" aria-pressed="${i===1}" class="${i===1?'active':''}">${s}</button>`).join('')}</div></div>
 <div id="alerts" class="alerts" hidden aria-live="polite"></div>
 <button id="btn-finance" class="top-chip" aria-pressed="false" aria-controls="drawer-finance">财政</button>
 <button id="btn-layer" class="top-chip" aria-pressed="false" aria-controls="drawer-layer">图层</button>
 <button id="btn-settings" class="top-chip" aria-pressed="false" aria-controls="drawer-settings">设置</button>
 <button id="sound" class="top-icon" aria-label="声音" aria-pressed="true">♪</button><button id="help" class="top-icon" aria-label="操作说明">?</button></div></header>
 <aside class="inspector" aria-label="城市手记"><div class="panel-title">城市手记</div>
 <div class="milestone"><div><b id="ms-name"></b><span id="ms-line"></span></div><div class="ms-bar"><i id="ms-fill"></i></div><small id="ms-next"></small></div>
 <div class="stat"><span>居民 / 岗位</span><b id="jobs">0 / 0</b></div><div class="stat"><span>满意度</span><b id="mood">—</b></div><div class="stat"><span>平均通勤</span><b id="commute">—</b></div><div class="stat"><span>上月收支</span><b id="balance">—</b></div><div class="stat"><span>建筑 / 树木</span><b id="count">0</b></div>
 <hr><div class="eyebrow">城市需求</div><div class="demand">${['住宅','商业','工业'].map((n,i)=>`<div class="bar" data-z="${i+1}" tabindex="0"><span>${n}</span><div><i id="d${i}"></i></div></div>`).join('')}</div></aside>
 <aside id="drawer-finance" class="drawer" hidden aria-label="财政"><div class="drawer-title">财政 · 税率与预算 <button type="button" data-close-drawer aria-label="关闭">关闭</button></div>
 ${(['r','c','i'] as const).map((k,i)=>`<label class="slider"><span>${['住宅税','商业税','工业税'][i]}</span><input type="range" min="0" max="20" step="1" data-tax="${k}"><b id="tax-${k}"></b></label>`).join('')}
 <label class="slider"><span>服务预算</span><input type="range" min="50" max="150" step="10" id="budget"><b id="budget-v"></b></label>
 <div class="ledger" id="ledger"></div></aside>
 <aside id="drawer-layer" class="drawer" hidden aria-label="信息图层"><div class="drawer-title">信息图层 <button type="button" data-close-drawer aria-label="关闭">关闭</button></div>
 <div class="layer-btns" role="group" aria-label="图层选择">${LAYERS.map(([k,n])=>`<button type="button" data-layer="${k}" aria-pressed="${k==='none'}" title="${n}"><span class="layer-ico">${LAYER_ICON[k]}</span><span>${n}</span></button>`).join('')}</div>
 <div class="layer-legend" id="layer-legend"><span>低</span><i></i><span>高</span><small id="layer-legend-note">偏高更好</small></div>
 <p class="drawer-note spaced">放置公共设施时会自动打开对应覆盖图层，并预览新增范围。</p></aside>
 <aside id="drawer-settings" class="drawer" hidden aria-label="存档与设置"><div class="drawer-title">存档与设置 <button type="button" data-close-drawer aria-label="关闭">关闭</button></div>
 <div class="row"><button id="save" class="text-button">⇩ 存档</button><button id="load" class="text-button">⇧ 读档</button></div>
 <div class="row"><button id="load-safety" class="text-button">↺ 读应急档</button></div><p class="drawer-note" id="safety-info"></p>
 <div class="row"><button id="new" class="text-button">◇ 新城市</button><button id="demo" class="text-button">◈ 示例街区</button></div>
 <div class="row"><button id="grid" class="text-button" aria-pressed="false">▦ 网格</button><button id="reset" class="text-button">◎ 回到中心</button></div>
 <div class="row"><button id="daynight" class="text-button" aria-pressed="true">☾ 昼夜交替</button><button id="guide-again" class="text-button">✎ 新手引导</button></div>
 <p class="drawer-note soft">切换城市会替换当前未存档的进度。</p></aside>
 <div id="debug-panel" hidden><div class="eyebrow">调试 · F3 关闭</div><p id="perf">正在测量…</p><button id="stress" class="text-button">载入密集测试城</button></div>
 <section id="guide" hidden aria-live="polite"><div class="guide-head"><span id="guide-step"></span><button id="guide-skip" aria-label="跳过引导">跳过</button></div><b id="guide-title"></b><p id="guide-body"></p></section>
 <div id="banner" role="status" hidden><small>里程碑</small><b id="banner-name"></b><span id="banner-line"></span><em id="banner-reward"></em></div>
 <div class="dock">
 <div id="toast" role="status">欢迎来到银杏街区。铺路、划区，看城市慢慢长大。</div>
 <section class="tool-context" aria-label="当前工具"><div class="tool-context-head"><b id="tool-name">浏览</b><span id="tool-hint">拖动画面探索</span></div>
 <div class="services" id="services" hidden>${SERVICE_KINDS.map(k=>`<button data-service="${k}" title="${SERVICES[k].desc}" aria-pressed="false"><b>${SERVICES[k].label}</b><span>¥${SERVICES[k].cost.toLocaleString('zh-CN')} · 月 ¥${SERVICES[k].upkeep}</span></button>`).join('')}</div></section>
 <nav class="toolbar" aria-label="建造工具"><div class="tool-group">${TOOLS.map((k,i)=>`<button data-tool="${k}" class="tool" aria-pressed="false"><span class="tool-icon">${TOOL_INFO[k].icon}</span><span>${TOOL_INFO[k].label}</span><kbd>${i+1}</kbd></button>`).join('')}</div></nav></div>
 <footer><span><i></i> 慢慢来，城市会长大。</span><div class="zoom-controls"><button id="minus" aria-label="缩小">−</button><span id="zoom">100%</span><button id="plus" aria-label="放大">+</button></div><span class="footer-right">程序绘制 · 每一栋都不一样</span></footer>
 <div id="minimap-wrap" aria-label="小地图"><canvas id="minimap" width="144" height="144"></canvas><span class="minimap-hint">方向键 / WASD 平移</span></div>
 <div id="cost-tag" hidden></div>
 <div id="demand-tip" class="demand-tip" hidden role="tooltip"></div>
 <aside id="building-card" hidden aria-live="polite"><button type="button" id="card-close" aria-label="关闭">关闭</button><div id="card-body"></div></aside>
 <dialog id="confirm-dialog"><h2 id="confirm-title">确认</h2><p id="confirm-body"></p><div class="welcome-actions"><button id="confirm-ok" value="ok">确定</button><button id="confirm-cancel" value="cancel">取消</button></div></dialog>
 <dialog id="help-dialog"><h2>欢迎来到梦城</h2><p>新城市先在大道边建一座「水电站」（公共工具），没有水电的分区不会生长。然后用「道路」拖出街道，用住宅、商业、工业刷子框选道路两侧 3 格内的空地。</p><p>派出所、消防站、小学、诊所、公园沿道路网覆盖周边，覆盖越好地价和满意度越高；工业带来污染和噪音。满意度低时居民会搬走，长期空置的建筑会被废弃。顶栏「图层」可查看地价、污染、噪音、满意度和各设施覆盖。</p><p>「财政」里可调住宅、商业、工业税率和服务预算：加税增加收入但压低需求和满意度，预算影响覆盖半径和维护费。每月按税收结算。</p><p>居民达到 50、150、400、1000、2000 人时到达新的里程碑，解锁派出所与消防站、小学与诊所、4 层以上的公寓，并获得一笔建设奖励。</p><p>浏览工具拖动画面，点击建筑查看详情；其他工具下按住空格、右键或中键拖动。滚轮缩放。方向键或 WASD 平移，左下角有小地图。数字 1–8 切换工具，P 暂停，G 网格，M 静音，Ctrl+Z 撤销，Esc 浏览。地图上的 ⚡ / 🏚️ 标记没有水电或已空置的建筑，顶栏会汇总提醒。悬停右侧需求条可看原因。新城市 / 示例 / 读档前会确认并自动存应急档。每月自动存档。</p><button id="close-help">开始建造</button></dialog>
 <dialog id="welcome"><h2>欢迎来到梦城</h2><p>一座慢慢长大的小城：铺路、划区、建公共设施，居民会自己搬来。秋天银杏会变黄，傍晚窗户一扇扇亮起来。</p><div class="welcome-actions"><button id="start-guided">从一片空地开始 <small>带新手引导</small></button><button id="start-demo">先逛逛银杏街区 <small>已经建好的示例</small></button></div></dialog>`;
const sound=new Sound();
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
const app=new Application();await app.init({resizeTo:window,backgroundAlpha:0,antialias:true,resolution:Math.min(devicePixelRatio,2),autoDensity:true});
$('#scene').appendChild(app.canvas);
// Cars sit between ground and buildings: buildings never stand on roads, so only shadows (correctly) fall over them.
// Lamp light pools sit on the ground untinted, so they glow when the scene darkens; fx (birds, leaves, cloud shadows) floats above the city; sky (rain, snow) is in screen space.
// Ground, lamp pools and info layers are cached per 32×32 chunk (see paintGround); `ground`/`lamps` point at the chunk being painted.
const world=new Container(),groundLayer=new Container(),lampLayer=new Container(),infoLayer=new Container(),cars=new Graphics(),objects=new Container(),fx=new Graphics(),overlay=new Graphics(),markers=new Graphics(),sky=new Graphics();world.addChild(groundLayer,lampLayer,infoLayer,cars,objects,fx,overlay,markers);
let ground=new Graphics(),lamps=new Graphics();
const vehicles=new Vehicles(cars),ambience=new Ambience(fx,sky);app.stage.addChild(world,sky);
const cache=new ArtCache(app);
let city=createDemo(),sim:SimState=freshSim(city),tool:Tool='select',grid=false,hover:Point|null=null,speed=1,stress=false;
let serviceKind:ServiceKind='utility',layer:Layer='none',analysis:Analysis|null=null,layerBeforeService:Layer='none';
let coveragePreview:{kind:ServiceKind;cov:Float32Array;gain:Float32Array}|null=null,previewKey='',previewChunks=new Set<number>(),selectedId:number|null=null;
let pointer:{x:number;y:number}={x:0,y:0};
let minimapDirty=true; // set when the map or the problem list changes; see paintMinimap

let camera={x:innerWidth*.5,y:innerHeight*.52-city.size*16,zoom:1};
// by/h: the sprite's resting y and texture height, for the grow-in animation.
type Shown={sprite:Sprite;flag:Sprite|null;flags:Texture[]|null;lit:Sprite|null;key:string;by:number;h:number};
const sprites=new Map<number,Shown>();let ordered:Building[]=[];
let season:Season=seasonOf(0),tint=0xffffff,night=0;
function freshSim(c:City){const s=newState(7),k=census(c);s.demand=computeDemand(k,s.taxes,s.happiness);s.pop=k.pop;s.jobs=k.cJobs+k.iJobs;s.milestone=levelFor(s.pop);return s;}
// --- Simulation worker --------------------------------------------------------
// The worker owns the authoritative city and steps it on a fixed tick. Edits apply here at once (prediction) and are sent along;
// snapshots older than the last edit we sent are stale, so only their events (sounds, milestones) are used.
const worker=new Worker(new URL('./sim.worker.ts',import.meta.url),{type:'module'});
let sentSeq=0;
const post=(m:ToHost)=>worker.postMessage(m);
function edit(e:Edit):EditResult{const r=applyEdit(city,sim,e);post({type:'edit',seq:++sentSeq,edit:e});return r;}
function loadWorker(){post({type:'load',seq:++sentSeq,city:city.serialize(),sim:structuredClone(sim)});}
// Render-side interpolation between fixed ticks: HUD numbers ease from the previous day's values, new buildings grow in.
const lerp={pop:0,money:0,fromPop:0,fromMoney:0,at:0,ms:500};
const born=new Map<number,number>();
let workerStepMs=0,snapshots=0,applyMs=0;
worker.onmessage=(e:MessageEvent<Snapshot>)=>{
 const s=e.data,ev=s.events;snapshots++;
 if(ev.grown)sound.grow();
 for(const m of ev.milestones)celebrate(m);
 if(ev.monthEnd&&s.sim.lastIncome>s.sim.lastUpkeep)sound.coin();
 if(s.seq<sentSeq)return;
 workerStepMs=s.stepMs;
 const now=performance.now();
 if(ev.days){for(const b of s.buildings)if(!city.buildings.has(b.id))born.set(b.id,now);
  lerp.fromPop=shownPop();lerp.fromMoney=shownMoney();lerp.at=now;lerp.ms=Math.min(Math.max(s.dayMs,250),1000);}
 else{lerp.fromPop=s.sim.pop;lerp.fromMoney=s.sim.money;}
 const level=sim.milestone;
 city.setBuildings(s.buildings,s.nextId);city.roads.set(s.roads);city.zones.set(s.zones);sim=s.sim;
 if(sim.milestone!==level)refreshUnlocks();
 if(s.analysis)analysis=s.analysis;
 if(seasonOf(sim.day)!==season){season=seasonOf(sim.day);if(ev.days)status(`${SEASON_LABEL[season]}天到了。`);}
 mapChanged();refreshBuildingCard();simChanged();applyMs=performance.now()-now;
 if(ev.monthEnd)saveGame(AUTO_SLOT,snapshot()).catch(()=>{});
};
const ease=(t:number)=>t>=1?1:1-(1-t)**3;
const lerpT=()=>ease(Math.min(1,(performance.now()-lerp.at)/lerp.ms));
const shownPop=()=>Math.round(lerp.fromPop+(sim.pop-lerp.fromPop)*lerpT());
const shownMoney=()=>lerp.fromMoney+(sim.money-lerp.fromMoney)*lerpT();
const status=(s:string)=>{$('#toast').textContent=s;};
const fail=(s:string)=>{status(s);sound.error();};
const yuan=(n:number)=>`¥${Math.round(n).toLocaleString('zh-CN')}`;
// Population and money ease between simulation ticks; written every frame, touched only when the text changes.
let hudText='';
function hudFrame(){const p=shownPop(),m=shownMoney(),t=`${p}|${Math.round(m)}`;if(t===hudText)return;hudText=t;
 $('#pop').textContent=p.toLocaleString('zh-CN');$('#money').textContent=yuan(m);$('#money').classList.toggle('negative',m<0);}
function updateHud(){
 $('#mood').textContent=sim.pop?`${Math.round(sim.happiness*100)}%`:'—';
 $('#commute').textContent=sim.commute?`${Math.round(sim.commute)} 分钟`:'—';
 for(const k of ['r','c','i'] as const){$<HTMLInputElement>(`[data-tax="${k}"]`).value=String(sim.taxes[k]);$(`#tax-${k}`).textContent=`${sim.taxes[k]}%`;}
 $<HTMLInputElement>('#budget').value=String(Math.round(sim.budget*100));$('#budget-v').textContent=`${Math.round(sim.budget*100)}%`;
 const L=sim.ledger;$('#ledger').innerHTML=sim.day<30?'<span>第一个月结束后显示账目</span>':`<span>税收</span><b>+${yuan(L.tax)}</b><span>道路维护</span><b>−${yuan(L.roads)}</b><span>公共设施</span><b>−${yuan(L.services)}</b><span>树木养护</span><b>−${yuan(L.trees)}</b>`;
 hudFrame();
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

// —— M6 batch 3: alerts, problem markers, demand tips, minimap, WASD ——
let problems:Problem[]=[];
let problemKey='';
function updateAlerts(){
 problems=collectProblems(city,analysis);
 const sum=summarizeProblems(problems);
 const key=`${sum.noUtility}|${sum.abandoned}|${cityVersion}`;
 const box=$('#alerts');
 if(key!==problemKey){
  problemKey=key;
  const bits:string[]=[];
  if(sum.noUtility)bits.push(`<button type="button" class="alert-chip util" data-alert="noUtility" title="点击跳到第一处">⚡ ${sum.noUtility} 处无水电</button>`);
  if(sum.abandoned)bits.push(`<button type="button" class="alert-chip empty" data-alert="abandoned" title="点击跳到第一处">🏚 ${sum.abandoned} 栋空置</button>`);
  box.innerHTML=bits.join('');
  box.hidden=!bits.length;
  box.querySelectorAll<HTMLButtonElement>('[data-alert]').forEach(b=>b.onclick=()=>{
   const kind=b.dataset.alert as Problem['kind'];
   const p=problems.find(x=>x.kind===kind);if(!p)return;
   const mid={x:p.x+p.w/2,y:p.y+p.d/2};const q=iso(mid.x,mid.y);
   camera={x:innerWidth/2-q.x*camera.zoom,y:innerHeight/2-q.y*camera.zoom,zoom:Math.max(camera.zoom,.9)};
   const bld=city.buildings.get(p.id);if(bld)showBuildingCard(bld);render();
   status(kind==='noUtility'?`已定位：${p.label} · 没有水电`:`已定位：${p.label} · 空置 / 废弃边缘`);
  });
 }
 paintProblems();
}

// Static markers in world space (they pan and zoom with the map), redrawn only when a snapshot changes the problem list.
function paintProblems(){
 markers.clear();
 if(!problems.length)return;
 for(const p of problems){
  const cx=p.x+p.w/2,cy=p.y+p.d/2,o=iso(cx,cy);
  const y=o.y-28;
  // Disc + glyph
  markers.circle(o.x,y,9).fill({color:p.kind==='noUtility'?0xf0c24a:0xc47a6a,alpha:.95}).stroke({color:0x3d4068,width:1.5,alpha:.55});
  markers.circle(o.x,y,3.2).fill({color:0xffffff,alpha:.9});
  if(p.kind==='noUtility'){
   markers.moveTo(o.x-3.5,y-5).lineTo(o.x,y+5).lineTo(o.x+3.5,y-5).stroke({color:0x5a4a18,width:1.6});
  }else{
   markers.rect(o.x-3,y-3.5,6,7).stroke({color:0x5a3030,width:1.4});
  }
 }
}

// Demand tips: titles refresh on each sim snapshot; an open tip refreshes with them. The tip lives outside the inspector
// (whose overflow and backdrop-filter would clip it) and is placed with position:fixed beside the hovered bar.
let demandTipFor:HTMLElement|null=null;
function refreshDemandTips(){
 const k=census(city),tips=[1,2,3].map(z=>explainDemand(z as 1|2|3,k,sim.taxes,sim.happiness,sim.demand));
 document.querySelectorAll<HTMLElement>('.demand .bar').forEach((el,i)=>{ el.setAttribute('aria-label', tips[i].title); });
 if(demandTipFor)showDemandTip(demandTipFor);
}
function showDemandTip(el:HTMLElement){
 demandTipFor=el;
 const z = Number(el.dataset.z) as 1|2|3;
 const tip = explainDemand(z, census(city), sim.taxes, sim.happiness, sim.demand);
 const box = $('#demand-tip');
 box.hidden = false;
 box.innerHTML = `<b>${tip.title}</b><ul>${tip.lines.map(l=>`<li>${l}</li>`).join('')}</ul>`;
 const bar=el.getBoundingClientRect(),panel=document.querySelector('.inspector')!.getBoundingClientRect(),h=box.offsetHeight;
 if(innerWidth<=760){box.style.right='10px';box.style.left='10px';box.style.top=`${Math.max(8,panel.top-h-8)}px`;return;}
 box.style.left='';box.style.right=`${Math.round(innerWidth-panel.left+10)}px`;
 box.style.top=`${Math.round(Math.max(8,Math.min(innerHeight-h-8,bar.top+bar.height/2-h/2)))}px`;
}
function hideDemandTip(){ demandTipFor=null; $('#demand-tip').hidden = true; }
// Everything derived from the simulation (problem list, alert chips, markers, demand tips, minimap) refreshes per snapshot,
// not per frame or per render.
function simChanged(){updateAlerts();refreshDemandTips();minimapDirty=true;paintMinimap();}

// Tutorial card: advance through every step already done, then point at the tool for the next one.
function updateGuide(){guideStep();placeBuildingCard();}
function guideStep(){
 const card=$('#guide');document.querySelectorAll('.guide-pulse').forEach(e=>e.classList.remove('guide-pulse'));
 if(sim.tutorial<0||sim.tutorial>=TUTORIAL.length){card.hidden=true;return;}
 const k=counts(city);let at=sim.tutorial;
 while(at<TUTORIAL.length&&TUTORIAL[at].done(k,sim))at++;
 if(at!==sim.tutorial){sound.coin();edit({t:'tutorial',step:at<TUTORIAL.length?at:-1});}
 if(at>=TUTORIAL.length){card.hidden=true;status('引导完成。剩下的，就按你喜欢的样子慢慢建吧。');return;}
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
function visibleBounds(){const p=[uniso(-camera.x/camera.zoom,-camera.y/camera.zoom),uniso((innerWidth-camera.x)/camera.zoom,-camera.y/camera.zoom),uniso(-camera.x/camera.zoom,(innerHeight-camera.y+180)/camera.zoom),uniso((innerWidth-camera.x)/camera.zoom,(innerHeight-camera.y+180)/camera.zoom)];return {x0:Math.max(0,Math.floor(Math.min(...p.map(v=>v.x)))-3),x1:Math.min(city.size-1,Math.ceil(Math.max(...p.map(v=>v.x)))+3),y0:Math.max(0,Math.floor(Math.min(...p.map(v=>v.y)))-3),y1:Math.min(city.size-1,Math.ceil(Math.max(...p.map(v=>v.y)))+3)};}
// Distance (in tiles, capped) from roads, zones or buildings; drives sidewalks and the noise dissolve around the district.
let dev=new Uint8Array(0);
function computeDev(){
 const S=city.size,N=S*S;if(dev.length!==N)dev=new Uint8Array(N);
 dev.fill(255);const q:number[]=[];
 for(let i=0;i<N;i++)if(city.roads[i]||city.cells[i]||city.zones[i]){dev[i]=0;q.push(i);}
 for(let h=0;h<q.length;h++){const i=q[h],x=i%S,y=(i/S)|0,n=dev[i]+1;if(n>6)continue;
  for(const [dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=S||Y>=S)continue;const j=Y*S+X;if(dev[j]>n){dev[j]=n;q.push(j);}}}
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
// --- Ground chunks ----------------------------------------------------------------
// The static ground (tiles, roads, lamp pools, sidewalk details) is painted once per 32×32 chunk and kept as retained geometry,
// so panning only flips visibility. A chunk is repainted when a tile within 7 of it changes (the dissolve and road markings
// look that far), or when the season, grid or detail level changes. Info layers are a separate chunked overlay.
// Each chunk keeps a detailed and a far-zoom version, so zooming across the 50% threshold does not throw the cache away.
type Lod={g:Graphics;l:Graphics;key:string;dirty:boolean};
type Chunk={cx:number;cy:number;lod:[Lod,Lod];info:Graphics;infoOf:Analysis|null;infoLayer:Layer};
let chunks:Chunk[]=[],chunkN=0,shadow=new Uint8Array(0),chunkBuilds=0,chunkMs=0,groundPending=false;
const MARGIN=7,CHUNK_BUDGET_MS=8;
function resetChunks(){
 for(const c of chunks){for(const v of c.lod){v.g.destroy();v.l.destroy();}c.info.destroy();}
 chunkN=Math.ceil(city.size/CHUNK);chunks=[];shadow=new Uint8Array(city.size*city.size).fill(255);
 const lod=():Lod=>{const v={g:new Graphics(),l:new Graphics(),key:'',dirty:true};v.g.visible=v.l.visible=false;return v;};
 for(let cy=0;cy<chunkN;cy++)for(let cx=0;cx<chunkN;cx++){const c:Chunk={cx,cy,lod:[lod(),lod()],info:new Graphics(),infoOf:null,infoLayer:'none'};c.info.visible=false;chunks.push(c);}
 // Back to front, so details overhanging a chunk edge sit under the chunk in front.
 for(const c of [...chunks].sort((a,b)=>a.cx+a.cy-(b.cx+b.cy))){for(const v of c.lod){groundLayer.addChild(v.g);lampLayer.addChild(v.l);}infoLayer.addChild(c.info);}
 markChanges();
}
// Diff a per-tile code (road, zone, occupied) against the last painted state; dirty every chunk within MARGIN of a change.
function markChanges(){
 const S=city.size;let any=false;
 for(let i=0;i<S*S;i++){const code=city.roads[i]|city.zones[i]<<1|(city.cells[i]?8:0);if(code===shadow[i])continue;shadow[i]=code;any=true;
  const x=i%S,y=(i/S)|0;
  for(let cy=Math.max(0,((y-MARGIN)/CHUNK)|0);cy<=Math.min(chunkN-1,((y+MARGIN)/CHUNK)|0);cy++)for(let cx=Math.max(0,((x-MARGIN)/CHUNK)|0);cx<=Math.min(chunkN-1,((x+MARGIN)/CHUNK)|0);cx++)for(const v of chunks[cy*chunkN+cx].lod)v.dirty=true;}
 if(any)computeDev();
}
// Repaints at most CHUNK_BUDGET_MS per call, nearest the view centre first; the ticker finishes the rest on later frames.
// Until then a chunk shows whatever it last painted (or its other detail level), never a hole.
function paintGround(){
 const b=visibleBounds(),detail=camera.zoom>=.5?1:0,t0=performance.now();
 const keyOf=(d:number)=>`${season}|${grid}|${d}`,key=keyOf(detail),other=keyOf(1-detail);
 const c0x=(b.x0/CHUNK)|0,c1x=(b.x1/CHUNK)|0,c0y=(b.y0/CHUNK)|0,c1y=(b.y1/CHUNK)|0,mx=(c0x+c1x)/2,my=(c0y+c1y)/2;
 const todo:Chunk[]=[];
 for(const c of chunks){
  const on=c.cx>=c0x&&c.cx<=c1x&&c.cy>=c0y&&c.cy<=c1y,want=c.lod[detail],alt=c.lod[1-detail];
  if(on&&(want.dirty||want.key!==key))todo.push(c);
  const show=!on?null:want.key===key||!(alt.key===other&&!alt.dirty)?want:alt;
  for(const v of c.lod)v.g.visible=v.l.visible=v===show;
  c.info.visible=on&&layer!=='none'&&(!!analysis||!!coveragePreview);
  if(c.info.visible&&(c.infoOf!==analysis||c.infoLayer!==layer)){paintInfo(c);c.infoOf=analysis;c.infoLayer=layer;}
 }
 todo.sort((p,q)=>Math.hypot(p.cx-mx,p.cy-my)-Math.hypot(q.cx-mx,q.cy-my));
 let k=0;
 for(;k<todo.length&&(k===0||performance.now()-t0<CHUNK_BUDGET_MS);k++){
  const c=todo[k],v=c.lod[detail];paintChunk(c,v,detail===1);v.key=key;v.dirty=false;chunkBuilds++;
  for(const u of c.lod)u.g.visible=u.l.visible=u===v;
 }
 groundPending=k<todo.length;chunkMs=performance.now()-t0;
}
function paintChunk(c:Chunk,v:Lod,detail:boolean){
 ground=v.g;lamps=v.l;ground.clear();lamps.clear();const S=city.size,L=LITTER[season];
 for(let y=c.cy*CHUNK;y<Math.min(S,(c.cy+1)*CHUNK);y++)for(let x=c.cx*CHUNK;x<Math.min(S,(c.cx+1)*CHUNK);x++){
  const i=y*S+x,road=city.roads[i],zone=city.zones[i],p=iso(x,y),pts=[p,iso(x+1,y),iso(x+1,y+1),iso(x,y+1)];
  const r=seeded(x*971+y*673+8),dist=Math.min(dev[i],Math.min(x,y,S-1-x,S-1-y));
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
// Info layer tint for one chunk, from the latest analysis the worker sent.
function paintInfo(c:Chunk){
 const g=c.info,S=city.size;g.clear();
 const a=analysis;
 const isCov=!!(SERVICE_KINDS as string[]).includes(layer);
 const prev=isCov&&coveragePreview&&coveragePreview.kind===layer?coveragePreview:null;
 const m=layer==='traffic'?null:isCov?(prev?.cov??a?.coverage[layer as ServiceKind]??null):a?a[layer as 'landValue'|'happiness'|'pollution'|'noise']:null;
 if(!m&&(layer!=='traffic'||!a))return;
 for(let y=c.cy*CHUNK;y<Math.min(S,(c.cy+1)*CHUNK);y++)for(let x=c.cx*CHUNK;x<Math.min(S,(c.cx+1)*CHUNK);x++){
  const i=y*S+x;if(Math.min(dev[i],x,y,S-1-x,S-1-y)>=3)continue;
  if(!m){if(city.roads[i])quad(g,x,y,x+1,y+1,ramp(a!.traffic.flow[i]/LANE_CAPACITY/1.2,true),.8);}
  // Low values keep the rose end of the ramp (an uncovered block reads as red); cells the planned facility adds turn mint.
  else if(prev&&prev.gain[i])quad(g,x,y,x+1,y+1,0x6ec4a0,.75);
  else quad(g,x,y,x+1,y+1,ramp(m[i],BAD_HIGH.has(layer)),.62);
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
// Visible buildings back to front. The full order is sorted once per city change; panning only filters it.
let cityVersion=0,objectsKey='',sortedKey='',sortedAll:Building[]=[];
function updateObjects(){
 const b=visibleBounds(),key=`${b.x0},${b.y0},${b.x1},${b.y1}|${cityVersion}|${season}|${night>0}`;
 if(key===objectsKey){applyLight();return;}objectsKey=key;
 if(sortedKey!==`${cityVersion}|${season}`){sortedKey=`${cityVersion}|${season}`;
  // Sort by footprint center; ties (same-shape lots offset diagonally) go by the axis the lot is long on.
  // Checked against every pair of 1×1/2×1/1×2/2×2 footprints that overlap on screen.
  sortedAll=[...city.buildings.values()].sort((a,b)=>(2*(a.x+a.y)+a.w+a.d)-(2*(b.x+b.y)+b.w+b.d)||(a.x*a.d+a.y*a.w)-(b.x*b.d+b.y*b.w));
  for(const [id,s]of sprites){const bb=city.buildings.get(id);if(!bb||artKey(bb,season)!==s.key){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();sprites.delete(id);}}}
 ordered=[];
 for(const e of sortedAll)if(e.x+e.w>=b.x0&&e.x<=b.x1&&e.y+e.d>=b.y0&&e.y<=b.y1)ordered.push(e);
 const list:Sprite[]=[];
 for(const bd of ordered){
  let s=sprites.get(bd.id);const o=iso(bd.x,bd.y);
  if(!s){const art=cache.get(bd,season);s={sprite:new Sprite(art.texture),flag:null,flags:null,lit:null,key:artKey(bd,season),by:o.y+art.y,h:art.texture.height};s.sprite.position.set(o.x+art.x,o.y+art.y);
   if(art.flags){s.flags=[art.flags[0].texture,art.flags[1].texture];s.flag=new Sprite(s.flags[0]);s.flag.position.set(o.x+art.flags[0].x,o.y+art.flags[0].y);}sprites.set(bd.id,s);}
  if(!s.lit&&night>0){const lit=cache.lit(bd,season);if(lit){s.lit=new Sprite(lit.texture);s.lit.position.set(o.x+lit.x,o.y+lit.y);}}
  list.push(s.sprite);if(s.flag)list.push(s.flag);if(s.lit)list.push(s.lit);
 }
 const kids=objects.children;
 if(kids.length!==list.length||list.some((v,i)=>kids[i]!==v)){objects.removeChildren();if(list.length)objects.addChild(...list);}
 applyLight();
}
// Per-frame light: tint the daytime art, fade lit windows in by night, flutter bunting when zoomed in.
let litShown=false;
// Buildings that appeared in the last simulation tick rise from the ground over about one tick.
function applyLight(){
 groundLayer.tint=tint;cars.tint=tint;fx.tint=tint;lampLayer.alpha=night;
 const flutter=camera.zoom>=.45,ms=performance.now(),now=ms/1000;
 for(const bd of ordered){const s=sprites.get(bd.id);if(!s)continue;s.sprite.tint=tint;
  let grow=1;const t0=born.get(bd.id);
  if(t0!==undefined){grow=ease(Math.min(1,(ms-t0)/lerp.ms));if(grow>=1)born.delete(bd.id);s.sprite.scale.y=Math.max(.05,grow);s.sprite.y=s.by+s.h*(1-s.sprite.scale.y);}
  if(s.flag){s.flag.visible=grow>=1;s.flag.tint=tint;const f=flutter?((now*2.2+bd.id*.37)|0)%2:0;if(s.flag.texture!==s.flags![f])s.flag.texture=s.flags![f];}
  if(s.lit)s.lit.alpha=grow>=1?night:0;}
}
const SCENE=[0xfdfaf3,0xf7f2e6],hexs=(n:number)=>'#'+n.toString(16).padStart(6,'0');
const mul=(a:number,b:number)=>{const m=(s:number)=>Math.round(((a>>s)&255)*((b>>s)&255)/255);return m(16)<<16|m(8)<<8|m(0);};
let sceneTint=-1;
function paintSky(){if(sceneTint===tint)return;sceneTint=tint;$('#scene').style.background=`radial-gradient(ellipse at 52% 53%,${hexs(mul(SCENE[0],tint))} 0,${hexs(mul(SCENE[1],mix(tint,0xffffff,.1)))} 75%)`;}
function render(){paintSky();infoLayer.alpha=1;objects.alpha=layer==='none'?1:layer==='traffic'?.6:.35;world.position.set(camera.x,camera.y);world.scale.set(camera.zoom);paintGround();updateObjects();paintHover();paintMinimap();$('#zoom').textContent=Math.round(camera.zoom*100)+'%';updateHud();}
function screenWorld(x:number,y:number){return {x:(x-camera.x)/camera.zoom,y:(y-camera.y)/camera.zoom};}
function cell(x:number,y:number){const p=screenWorld(x,y),q=uniso(p.x,p.y);return {x:Math.floor(q.x),y:Math.floor(q.y)};}
const clampCell=(p:Point)=>clampTo(city,p);
function hitBuilding(x:number,y:number){const p=screenWorld(x,y);for(let i=ordered.length-1;i>=0;i--){const b=ordered[i],o=iso(b.x,b.y),lx=p.x-o.x,ly=p.y-o.y;
 if(b.kind==='tree'){if(Math.abs(lx)<24&&ly>-55&&ly<20)return b;continue;}
 const h=heightOf(b),w=b.w,d=b.d;
 const poly=[iso(0,0,h),iso(w,0,h),iso(w,0),iso(w,d),iso(0,d),iso(0,d,h)];let inside=false;
 for(let j=0,k=poly.length-1;j<poly.length;k=j++){const a=poly[j],v=poly[k];if((a.y>ly)!==(v.y>ly)&&lx<(v.x-a.x)*(ly-a.y)/(v.y-a.y)+a.x)inside=!inside;}
 if(inside)return b;
 }return undefined;}
// --- Tools -----------------------------------------------------------------
const roadPlan=(a:Point,b:Point)=>planRoad(city,sim.money,a,b);
const serviceSpot=(p:Point)=>spotFor(city,sim,serviceKind,p);
// Undo stack: cell-level records (see edits.ts). Undo is sent to the worker as an ordinary edit, so time keeps running
// and untouched lots are never rolled back.
const undoStack:UndoRecord[]=[];
function undoLast(){
 const rec=undoStack.pop();if(!rec){status('没有可撤销的操作。');return;}
 const r=edit({t:'undo',rec});status(r.msg??'');if(r.ok){sound.demolish();hideBuildingCard();selectedId=null;previewKey='';mapChanged();}else sound.error();
}
// Apply an edit locally and in the worker, then report it.
function act(e:Edit){const pre=beginUndo(city,sim,e);const r=edit(e);if(r.ok&&pre){undoStack.push(finishUndo(city,sim,pre));if(undoStack.length>UNDO_DEPTH)undoStack.shift();}if(r.msg)status(r.msg);if(r.sound==='road')sound.road(r.n!);else if(r.sound)sound[r.sound]();if(r.ok){hideBuildingCard();selectedId=null;}return r;}
function setLayer(next:Layer,announce=false){layer=next;document.querySelectorAll<HTMLButtonElement>('[data-layer]').forEach(b=>{const on=b.dataset.layer===next;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
 const note=$('#layer-legend-note');note.textContent=next==='none'?'':BAD_HIGH.has(next)?'偏高更差':'偏高更好';$('#layer-legend').hidden=next==='none';
 if(announce&&next!=='none'){const name=LAYERS.find(([k])=>k===next)?.[1]??next;status(`信息图层：${name}`);}
 // Invalidate chunk info paint cache.
 for(const c of chunks){c.infoOf=null;}render();
}
function selectService(k:ServiceKind){serviceKind=k;document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>{const on=b.dataset.service===k;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});$('#tool-hint').textContent=`${SERVICES[k].desc} · 覆盖沿道路 ${SERVICES[k].radius} 格 · ¥${SERVICES[k].cost.toLocaleString('zh-CN')} · 月维护 ¥${SERVICES[k].upkeep}`;if(tool==='service'){setLayer(k);updateServicePreview();}paintHover();}
document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>b.onclick=()=>{sound.click();selectService(b.dataset.service as ServiceKind);if(tool!=='service')selectTool('service');});
document.querySelectorAll<HTMLButtonElement>('[data-layer]').forEach(b=>b.onclick=()=>{sound.click();clearServicePreview();setLayer(b.dataset.layer as Layer,true);});
document.querySelectorAll<HTMLInputElement>('[data-tax]').forEach(i=>i.oninput=()=>{edit({t:'taxes',taxes:{...sim.taxes,[i.dataset.tax as 'r'|'c'|'i']:Number(i.value)}});updateHud();});
$<HTMLInputElement>('#budget').oninput=e=>{edit({t:'budget',budget:Number((e.target as HTMLInputElement).value)/100});updateHud();};
let drag:{start:Point;end:Point}|null=null,picked:Building|undefined;
function showCostTag(tag:{text:string;bad:boolean}|null){const el=$('#cost-tag');if(!tag){el.hidden=true;return;}el.hidden=false;el.textContent=tag.text;el.classList.toggle('bad',tag.bad);el.style.left=`${pointer.x+18}px`;el.style.top=`${pointer.y+18}px`;}
// Recomputed only when the hovered cell (or tool / map / budget) changes. Only the planned facility's own reach is computed and
// merged with the existing coverage, and only chunks it touches (now or on the previous cell) repaint their info layer.
function updateServicePreview(){
 if(tool!=='service'||!hover){clearServicePreview();return;}
 const key=`${serviceKind}:${hover.x},${hover.y}:${cityVersion}:${sim.budget}`;if(key===previewKey)return;previewKey=key;
 const reach=Math.round(SERVICES[serviceKind].radius*Math.sqrt(sim.budget));
 const fresh=serviceCoverage(city,serviceKind,reach,[{x:hover.x,y:hover.y,w:2,d:2}],false),m=mergePreview(analysis?.coverage[serviceKind]??null,fresh);
 const gain=new Float32Array(fresh.length);for(const i of m.gain)gain[i]=1;
 coveragePreview={kind:serviceKind,cov:m.cov,gain};
 const touched=new Set<number>(),S=city.size;for(const i of m.gain)touched.add(((((i/S)|0)/CHUNK)|0)*chunkN+(((i%S)/CHUNK)|0));
 repaintInfoChunks(new Set([...previewChunks,...touched]));previewChunks=touched;
}
function clearServicePreview(){if(!coveragePreview&&!previewChunks.size)return;coveragePreview=null;previewKey='';repaintInfoChunks(previewChunks);previewChunks=new Set();}
function repaintInfoChunks(ids:Set<number>){for(const k of ids){const c=chunks[k];if(!c)continue;if(c.info.visible)paintInfo(c);else c.infoOf=null;}}
function paintHover(){overlay.clear();overlay.alpha=1;let tag:{text:string;bad:boolean}|null=null;
 if(!hover){showCostTag(null);if(tool==='service')clearServicePreview();return;}
 const tile=(x:number,y:number,c:number,a=.5)=>{const pts=[iso(x,y),iso(x+1,y),iso(x+1,y+1),iso(x,y+1)];overlay.poly(pts.flatMap(t=>[t.x,t.y])).fill({color:c,alpha:a}).stroke({color:INK,width:1,alpha:.35});};
 if(tool==='road'){const a=drag?drag.start:hover,b=drag?drag.end:hover,plan=roadPlan(a,b);tag=roadCostTag(city,sim.money,a,b);for(const p of plan.path)tile(p.x,p.y,plan.blocked||plan.cost>sim.money?0xdf9696:0x9e98d6,.55);showCostTag(tag);return;}
 const z=ZONE_TOOL[tool];
 if(z||tool==='erase'){
  if(tool==='erase'&&!drag&&picked){const b=picked;tag=eraseCostTag(city,hover,hover,b);for(let y=b.y;y<b.y+b.d;y++)for(let x=b.x;x<b.x+b.w;x++)tile(x,y,0xe5a6a2,.6);showCostTag(tag);return;}
  const a=drag?clampCell(drag.start):hover,b=drag?clampCell(drag.end):hover,r=rect(a,b);
  tag=z?zoneCostTag(city,a,b,z):eraseCostTag(city,a,b);
  for(let y=r.y0;y<=r.y1;y++)for(let x=r.x0;x<=r.x1;x++)tile(x,y,z?ZONE_COLOR[z]:0xe5a6a2,.45);showCostTag(tag);return;
 }
 if(tool==='service'){const ok=serviceSpot(hover).ok;tag=serviceCostTag(city,sim,serviceKind,hover);for(let y=hover.y;y<hover.y+2;y++)for(let x=hover.x;x<hover.x+2;x++)tile(x,y,ok?0x82b5a1:0xdf9696,.55);updateServicePreview();showCostTag(tag);return;}
 if(tool==='tree'){const ok=city.canPlace(hover.x,hover.y,1,1);tag=treeCostTag(city,sim.money,hover);tile(hover.x,hover.y,ok?0x82b5a1:0xdf9696,.55);showCostTag(tag);return;}
 showCostTag(null);
}
function selectTool(t:Tool){
 if(tool==='service'&&t!=='service'){clearServicePreview();setLayer(layerBeforeService);}
 if(t==='service'&&tool!=='service')layerBeforeService=layer;
 tool=t;document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>{const active=b.dataset.tool===t;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 $('#tool-name').textContent=TOOL_INFO[t].label;$('#tool-hint').textContent=TOOL_INFO[t].hint;$('#services').hidden=t!=='service';
 if(t==='service')selectService(serviceKind);else if(t!=='select')hideBuildingCard();
 app.canvas.style.cursor=t==='select'?'grab':'crosshair';drag=null;paintHover();
}
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>b.onclick=()=>{sound.tool();selectTool(b.dataset.tool as Tool);});
document.querySelectorAll<HTMLElement>('.demand .bar').forEach(el=>{
 el.addEventListener('pointerenter',()=>showDemandTip(el));
 el.addEventListener('pointerleave',()=>hideDemandTip());
 el.addEventListener('focus',()=>showDemandTip(el));
 el.addEventListener('blur',()=>hideDemandTip());
});
// After any change to the mirrored city: repaint dirty ground chunks and rebuild the draw list.
function mapChanged(){cityVersion++;minimapDirty=true;markChanges();render();}
const changed=mapChanged;
let down:{x:number;y:number;cx:number;cy:number;pan:boolean;button:number}|null=null,space=false,moved=false;
app.canvas.addEventListener('contextmenu',e=>e.preventDefault());
app.canvas.addEventListener('pointerdown',e=>{if(e.button>2)return;const pan=space||e.button!==0||tool==='select';down={x:e.clientX,y:e.clientY,cx:camera.x,cy:camera.y,pan,button:e.button};moved=false;app.canvas.setPointerCapture(e.pointerId);
 if(!pan&&(tool==='road'||tool==='erase'||ZONE_TOOL[tool])){const c=cell(e.clientX,e.clientY);drag={start:c,end:c};paintHover();}});
function hideBuildingCard(){$('#building-card').hidden=true;selectedId=null;}
function showBuildingCard(b:Building){selectedId=b.id;const r=inspectBuilding(city,sim,analysis,b);$('#card-body').innerHTML=formatBuildingCard(r);const card=$('#building-card');card.hidden=false;placeBuildingCard();}
// The guide card shares the top-left corner; while it is open the building card sits right below it instead of on top.
function placeBuildingCard(){const card=$('#building-card'),g=$('#guide');if(card.hidden)return;if(g.hidden||innerWidth<=760){card.style.top='';card.style.maxHeight='';return;}
 const top=Math.round(g.getBoundingClientRect().bottom+12);card.style.top=`${top}px`;card.style.maxHeight=`${Math.max(160,innerHeight-top-140)}px`;}
function refreshBuildingCard(){if(selectedId==null)return;const b=city.buildings.get(selectedId);if(!b){hideBuildingCard();return;}showBuildingCard(b);}
$('#card-close').onclick=()=>hideBuildingCard();
app.canvas.addEventListener('pointermove',e=>{pointer={x:e.clientX,y:e.clientY};if(down){const dx=e.clientX-down.x,dy=e.clientY-down.y;if(Math.hypot(dx,dy)>5)moved=true;if(down.pan){camera.x=down.cx+dx;camera.y=down.cy+dy;render();}}
 hover=cell(e.clientX,e.clientY);if(drag)drag.end=hover;picked=tool==='erase'?hitBuilding(e.clientX,e.clientY):undefined;paintHover();});
app.canvas.addEventListener('pointerup',e=>{if(!down)return;const pan=down.pan,button=down.button;down=null;
 // Only a plain left click opens the building card; right / middle drags just pan.
 if(pan){if(tool==='select'&&!moved&&button===0&&!space){const b=hitBuilding(e.clientX,e.clientY);if(b)showBuildingCard(b);else hideBuildingCard();}return;}
 const c=cell(e.clientX,e.clientY),d=drag;drag=null;
 if(tool==='road'&&d)act({t:'road',a:clampCell(d.start),b:clampCell(c)});
 else if(ZONE_TOOL[tool]&&d)act({t:'zone',a:d.start,b:c,z:ZONE_TOOL[tool]!});
 else if(tool==='erase'&&d){const b=!moved?hitBuilding(e.clientX,e.clientY):undefined;act(b?{t:'erase',id:b.id}:{t:'clear',a:d.start,b:c});}
 else if(tool==='tree'&&!moved)act({t:'tree',p:c});
 else if(tool==='service'&&!moved)act({t:'service',kind:serviceKind,p:c});
 changed();showCostTag(null);});
app.canvas.addEventListener('pointercancel',()=>{down=null;drag=null;showCostTag(null);});app.canvas.addEventListener('pointerleave',()=>{if(!down){hover=null;paintHover();showCostTag(null);}});
function zoom(value:number,x=innerWidth/2,y=innerHeight/2){camera=zoomAt(camera,{x,y},Math.max(.3,Math.min(2.5,value)));render();}
app.canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(camera.zoom*Math.exp(-e.deltaY*.0012),e.clientX,e.clientY);},{passive:false});
function toggleGrid(){grid=!grid;const b=$('#grid');b.textContent=grid?'▦ 隐藏网格':'▦ 网格';b.setAttribute('aria-pressed',String(grid));paintGround();}
$('#grid').onclick=toggleGrid;
function home(){const z=Math.min(.82,Math.max(.35,(innerWidth-80)/1250));camera={x:innerWidth*.51,y:innerHeight*.50-city.size*16*z,zoom:z};render();}
$('#reset').onclick=home;
$('#minus').onclick=()=>zoom(camera.zoom/1.2);$('#plus').onclick=()=>zoom(camera.zoom*1.2);
function setSpeed(s:number){speed=s;post({type:'speed',speed:s});updateGuide();document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>{const on=Number(b.dataset.speed)===s;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});}
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>b.onclick=()=>setSpeed(Number(b.dataset.speed)));
function replaceCity(next:City,nextSim:SimState){city=next;sim=nextSim;analysis=null;coveragePreview=null;previewKey='';previewChunks=new Set();undoStack.length=0;born.clear();selectedId=null;hideBuildingCard();lerp.fromPop=sim.pop;lerp.fromMoney=sim.money;vehicles.clear();ambience.reset();for(const s of sprites.values()){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();}sprites.clear();season=seasonOf(sim.day);
 loadWorker();setSpeed(speed);resetChunks();cityVersion++;refreshUnlocks();home();}
$('#stress').onclick=()=>{stress=!stress;const c=createDemo(stress);replaceCity(c,freshSim(c));$('#stress').textContent=stress?'返回示例街区':'载入密集测试城';status(stress?'已载入密集测试城：256×256，模拟照常在后台线程运行。':'已返回银杏街区示例。');};
function newCity(guided:boolean){const c=createEmpty(),s=freshSim(c);s.tutorial=guided?0:-1;replaceCity(c,s);selectTool(guided?'service':'road');if(guided)selectService('utility');status('一片新的土地。先在大道边建一座水电站，再拖出第一条街吧。');}
const snapshot=()=>({city:city.serialize(),sim:{...sim,demand:{...sim.demand}},savedAt:Date.now()});
const confirmDlg=$<HTMLDialogElement>('#confirm-dialog');
let confirmResolve:((ok:boolean)=>void)|null=null;
function askConfirm(title:string,body:string){return new Promise<boolean>(resolve=>{confirmResolve=resolve;$('#confirm-title').textContent=title;$('#confirm-body').textContent=body;confirmDlg.showModal();});}
$('#confirm-ok').onclick=()=>{confirmDlg.close();confirmResolve?.(true);confirmResolve=null;};
$('#confirm-cancel').onclick=()=>{confirmDlg.close();confirmResolve?.(false);confirmResolve=null;};
confirmDlg.addEventListener('cancel',()=>{confirmResolve?.(false);confirmResolve=null;});
async function confirmReplace(title:string,body:string){
 try{await saveGame(SAFETY_SLOT,snapshot());}catch{/* ignore */}
 closeDrawers();
 return askConfirm(title,body+'（已自动存一份到应急档。）');
}
$('#new').onclick=async()=>{if(await confirmReplace('开始新城市？','当前进度会被替换。'))newCity(true);};
$('#guide-skip').onclick=()=>{edit({t:'tutorial',step:-1});updateGuide();status('已跳过引导。随时可以在顶栏「设置」里重新打开。');};
$('#guide-again').onclick=()=>{if(sim.tutorial>=0)return;edit({t:'tutorial',step:0});updateGuide();status('新手引导已打开，已完成的步骤会自动跳过。');};
$('#demo').onclick=async()=>{if(await confirmReplace('载入示例街区？','当前进度会被替换。')){const c=createDemo();replaceCity(c,freshSim(c));status('已返回银杏街区示例。');}};
$('#save').onclick=async()=>{try{await saveGame('slot1',snapshot());status(`已存档：${dateLabel(sim.day)}。`);}catch{status('存档失败：浏览器不允许写入本地存储。');}};
// 读档 reads the manual slot, then the monthly auto slot. The safety slot has its own button and is never written by auto-save.
$('#load').onclick=async()=>{try{const g=(await loadGame('slot1'))??(await loadGame(AUTO_SLOT));if(!g)return status('还没有存档。');if(!(await confirmReplace('读取存档？','当前进度会被替换。')))return;replaceCity(City.from(g.city,MAP_SIZE),upgradeState(g.sim));status(`已读档：${dateLabel(g.sim.day)}。`);}catch{status('读档失败。');}};
// Reading the safety slot first keeps it in memory, so confirmReplace can store the current city there: 读应急档 twice swaps back.
$('#load-safety').onclick=async()=>{try{const g=await loadGame(SAFETY_SLOT);if(!g)return status('还没有应急档。');if(!(await confirmReplace('读取应急档？',`${safetyLabel(g)}。当前进度会被替换`)))return;replaceCity(City.from(g.city,MAP_SIZE),upgradeState(g.sim));status(`已读应急档：${dateLabel(g.sim.day)}。`);}catch{status('读取应急档失败。');}};
async function refreshSafetyInfo(){try{$('#safety-info').textContent=safetyLabel(await loadGame(SAFETY_SLOT));}catch{$('#safety-info').textContent='应急档：浏览器不允许读取本地存储';}}
// Top-bar drawers: finance / layer / settings. One open at a time.
const DRAWER_BTNS:Record<string,string>={finance:'btn-finance',layer:'btn-layer',settings:'btn-settings'};
function closeDrawers(){for(const id of Object.keys(DRAWER_BTNS)){const d=$(`#drawer-${id}`);d.hidden=true;const b=$(`#${DRAWER_BTNS[id]}`);b.setAttribute('aria-pressed','false');}}
function openDrawer(id:string){const d=$(`#drawer-${id}`),was= !d.hidden;closeDrawers();if(was)return;d.hidden=false;$(`#${DRAWER_BTNS[id]}`).setAttribute('aria-pressed','true');}
$('#btn-finance').onclick=()=>{sound.click();openDrawer('finance');};
$('#btn-layer').onclick=()=>{sound.click();openDrawer('layer');};
$('#btn-settings').onclick=()=>{sound.click();openDrawer('settings');refreshSafetyInfo();};
document.querySelectorAll('[data-close-drawer]').forEach(b=>(b as HTMLButtonElement).onclick=()=>closeDrawers());
document.addEventListener('pointerdown',e=>{const t=e.target as Node;if(!(t instanceof Element))return;if(t.closest('.drawer')||t.closest('.top-chip')||t.closest('dialog'))return;closeDrawers();});
// Debug panel: ?debug on load, F3 toggles.
let debugMode=new URLSearchParams(location.search).has('debug');
function setDebug(on:boolean,announce=false){debugMode=on;$('#debug-panel').hidden=!on;if(announce)status(on?'已打开调试面板（F3 关闭）。':'已关闭调试面板。');}
setDebug(debugMode);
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
window.addEventListener('keydown',e=>{if(dialog.open||welcome.open||confirmDlg.open)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undoLast();return;}if(e.key==='F3'){e.preventDefault();setDebug(!debugMode,true);return;}if(e.key==='Escape'){if(!$('#building-card').hidden){hideBuildingCard();return;}if(Array.from(document.querySelectorAll('.drawer')).some(d=>!(d as HTMLElement).hidden)){closeDrawers();return;}selectTool('select');return;}if(e.ctrlKey||e.metaKey||e.altKey)return;if(PAN_CODES.has(e.code)&&!(e.target instanceof HTMLInputElement)){panKeys.add(e.code);e.preventDefault();}if(e.key.toLowerCase()==='m')toggleSound();if(e.code==='Space'){space=true;e.preventDefault();}const k=e.key.toLowerCase();if(k==='g')toggleGrid();if(k==='p')setSpeed(speed?0:1);const n=Number(e.key);if(n>=1&&n<=TOOLS.length)selectTool(TOOLS[n-1]);});
window.addEventListener('keyup',e=>{if(e.code==='Space')space=false;panKeys.delete(e.code);});window.addEventListener('blur',()=>{space=false;panKeys.clear();down=null;drag=null;});
let lastWidth=innerWidth,lastHeight=innerHeight;window.addEventListener('resize',()=>{camera.x+=(innerWidth-lastWidth)/2;camera.y+=(innerHeight-lastHeight)/2;lastWidth=innerWidth;lastHeight=innerHeight;render();});
// The simulation clock lives in the worker; each frame only animates, interpolates and reports.
let frames:number[]=[];app.ticker.add(t=>{
 frames.push(t.elapsedMS);if(frames.length>300)frames.shift();
 if(frames.length%30===0){const avg=frames.reduce((a,b)=>a+b,0)/frames.length;$('#perf').textContent=`${Math.round(1000/avg)} FPS · ${ordered.length} 可见物件 · ${cache.size} 缓存纹理 · ${city.size}² 地图 · 模拟 ${workerStepMs.toFixed(0)} ms/天（后台线程）`;}
 const dt=Math.min(t.elapsedMS,100)/1000;
 panFromKeys(dt);
 vehicles.update(city,speed?analysis?.traffic??null:null,dt,[0,1,1.5,2][speed]);
 ambientFrame(dt);
 hudFrame();
 if(born.size)applyLight();
 if(groundPending)paintGround();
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
 sound.ambient({night,rain:ambience.mix.rain,traffic:speed?analysis?.traffic.commuters??0:0,running:speed>0});
 const text=`${night>.5?'☾':ambience.mix.rain>.5?'☂':ambience.mix.snow>.5?'❄':'☀'} ${clockLabel(ambience.time)} · ${SEASON_LABEL[season]} · ${WEATHER_LABEL[ambience.weather]}`;
 if(text!==clockText){clockText=text;$('#clock').textContent=text;}
}
// Read-only diagnostics used by manual/browser acceptance checks.

// Minimap: orthographic top-down overview; click to centre the camera.
const minimap=$<HTMLCanvasElement>('#minimap');
const mctx=minimap.getContext('2d')!;
// The map part (roads, zones, buildings, problem dots) is drawn to an offscreen canvas only when a snapshot or edit marks it
// dirty; each render just copies it and strokes the viewport rectangle on top.
const minimapBase=document.createElement('canvas');minimapBase.width=minimap.width;minimapBase.height=minimap.height;
function paintMinimap(){
 if(minimapDirty){minimapDirty=false;paintMinimapBase(minimapBase.getContext('2d')!);}
 mctx.clearRect(0,0,minimap.width,minimap.height);mctx.drawImage(minimapBase,0,0);
 const s=minimap.width/city.size,b=visibleBounds();
 mctx.strokeStyle='#496c58'; mctx.lineWidth=1.5;
 mctx.strokeRect(b.x0*s, b.y0*s, Math.max(2,(b.x1-b.x0+1)*s), Math.max(2,(b.y1-b.y0+1)*s));
}
function paintMinimapBase(mctx:CanvasRenderingContext2D){
 const n=city.size, w=minimap.width, h=minimap.height, s=w/n;
 mctx.clearRect(0,0,w,h);
 mctx.fillStyle='#eef1e6'; mctx.fillRect(0,0,w,h);
 // Roads
 mctx.fillStyle='#c5c8bc';
 for(let y=0;y<n;y++) for(let x=0;x<n;x++) if(city.roads[y*n+x]) mctx.fillRect(x*s,y*s,Math.max(1,s),Math.max(1,s));
 // Zones
 const ZC=['','#6cc49766','#86a5e866','#f2b84b66'];
 for(let y=0;y<n;y++) for(let x=0;x<n;x++){ const z=city.zones[y*n+x]; if(z){ mctx.fillStyle=ZC[z]; mctx.fillRect(x*s,y*s,Math.max(1,s),Math.max(1,s)); } }
 // Buildings
 mctx.fillStyle='#5a7164aa';
 for(const b of city.buildings.values()){
  if(b.kind==='tree') continue;
  mctx.fillRect(b.x*s, b.y*s, Math.max(1,b.w*s), Math.max(1,b.d*s));
 }
 // Problem dots
 for(const p of problems){
  mctx.fillStyle=p.kind==='noUtility'?'#e6b422':'#c4656a';
  mctx.beginPath(); mctx.arc((p.x+p.w/2)*s,(p.y+p.d/2)*s, Math.max(1.5,s*1.2), 0, Math.PI*2); mctx.fill();
 }
}
minimap.addEventListener('pointerdown',e=>{
 const r=minimap.getBoundingClientRect();
 const x=Math.floor((e.clientX-r.left)/r.width*city.size);
 const y=Math.floor((e.clientY-r.top)/r.height*city.size);
 const p=iso(Math.max(0,Math.min(city.size-1,x))+.5, Math.max(0,Math.min(city.size-1,y))+.5);
 camera={x:innerWidth/2-p.x*camera.zoom,y:innerHeight/2-p.y*camera.zoom,zoom:camera.zoom}; render();
});

// Arrow keys / WASD pan (screen space). Held keys applied each frame.
const panKeys=new Set<string>();
const PAN_CODES=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyW','KeyA','KeyS','KeyD']);
function panFromKeys(dt:number){
 if(!panKeys.size) return;
 let dx=0, dy=0;
 if(panKeys.has('ArrowLeft')||panKeys.has('KeyA')) dx+=1;
 if(panKeys.has('ArrowRight')||panKeys.has('KeyD')) dx-=1;
 if(panKeys.has('ArrowUp')||panKeys.has('KeyW')) dy+=1;
 if(panKeys.has('ArrowDown')||panKeys.has('KeyS')) dy-=1;
 if(!dx&&!dy) return;
 const sp=420*dt;
 camera.x+=dx*sp; camera.y+=dy*sp; render();
}

Object.defineProperty(window,'dreamcity',{get:()=>({buildings:city.buildings.size,visible:ordered.length,textures:cache.size,camera:{...camera},frames:[...frames],mapSize:city.size,stress,tool,cars:vehicles.count,sim:{...sim},
 counts:counts(city),chunks:{total:chunks.length,visible:chunks.filter(c=>c.lod.some(v=>v.g.visible)).length,pending:groundPending,builds:chunkBuilds,lastMs:chunkMs},worker:{stepMs:workerStepMs,applyMs,snapshots,sentSeq},
 season,time:ambience.time,night,tint,weather:ambience.weather,weatherMix:{...ambience.mix},muted:sound.muted,lit:[...sprites.values()].filter(s=>s.lit).length,
 // Test hooks for acceptance checks: jump the visual clock or force a season repaint.
 setTime:(t:number)=>{ambience.clock=Math.floor(ambience.clock/DAY_SECONDS)*DAY_SECONDS+t*DAY_SECONDS;},setDay:(d:number)=>{edit({t:'day',day:d});season=seasonOf(d);changed();},setWeather:(w:Weather|null)=>{ambience.forced=w;},undo:undoLast,undoDepth:()=>undoStack.length,
 // Centre the camera on a tile at a zoom (benchmarks).
 look:(x:number,y:number,zoom:number)=>{const p=iso(x,y);camera={x:innerWidth/2-p.x*zoom,y:innerHeight/2-p.y*zoom,zoom};render();}})});
loadWorker();resetChunks();setSpeed(1);refreshUnlocks();home();selectTool('select');setLayer('none');
if(!localStorage.getItem('dreamcity.welcomed'))welcome.showModal();
