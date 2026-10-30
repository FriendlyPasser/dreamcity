import { Application, Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { City, createDemo, createEmpty, iso, uniso, zoomAt, seeded, roadShape, SERVICE_KINDS, CHUNK, MAP_SIZE, specs, ZONE_OF, isService, type Building, type Point, type Zone, type ServiceKind } from './core';
import { ArtCache, artKey, heightOf, INK, mix } from './art';
import { newState, upgradeState, census, computeDemand, dateLabel, ROAD_COST, TREE_COST, SERVICES, UTILITY_CAPACITY, effectiveCoverage, roadDistance, type SimState, type Analysis } from './sim';
import { applyEdit, clampCell as clampTo, rect, roadPlan as planRoad, serviceSpot as spotFor, UNDOABLE, type Edit, type EditResult } from './edits';
import { EditLedger, type AckOutcome, type EditAck, type UndoEntry } from './confirm';
import { roadCostTag, zoneCostTag, eraseCostTag, serviceCostTag, treeCostTag, inspectBuilding, formatBuildingCard, servicePreview, collectProblems, summarizeProblems, explainDemand, jobsTip, type Problem } from './inspect';
import type { DumpReply, FromHost, ToHost } from './simhost';
import { store as saveStore, loadGame, saveErrorText } from './save';
import { readSave, toStored, encodeSaveFile, decodeSaveFile, saveFileName, SaveContentError, type SaveGame } from './savefile';
import { SaveManager, backupThenConfirm, saveText, slotRows, clock, SLOT_OF, KIND_LABEL, type Dump, type SaveReport, type SaveKind, type SlotRead } from './saving';
import { growthBlockers, inspectLot, cycle, centerOn, type Blocker, type Spot } from './blockers';
import { formatTrends } from './trends';
import { Vehicles, drawWalker } from './vehicles';
import { LANE_CAPACITY } from './traffic';
import { seasonOf, clockLabel, DAY_SECONDS, SEASON_LABEL, WEATHER_LABEL, type Season, type Weather } from './seasons';
import { Ambience } from './ambience';
import { PanKeys, isModifier, isTypingTarget } from './keys';
import { Sound } from './audio';
import { MILESTONES, TUTORIAL, UNLOCK_LABEL, counts, isUnlocked, levelFor, unlockLevel, type Milestone } from './progress';
import { GOALS, SOFT_EVENTS, softById, openGoals, normalizeCityName, DEFAULT_CITY_NAME } from './goals';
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
const SPEED_GLYPH=['⏸','▶','▶▶','▶▶▶'],SPEED_LABEL=['暂停','一倍速','二倍速','三倍速'];
// The 住宅区 tool paints one of four residential zones, picked in the tool bar: low, medium or high density, or mixed-use.
// [zone, name, tile line, tool hint]
// [zone, name, tile line, tool hint]; the hints state each type's trade-off (#27, numbers from `npm run balance`).
const DENSITIES:[Zone,string,string,string][]=[[4,'低密度','独栋小屋 · ≤2 层','独栋小屋：居民最少、满意度最高，对水电和学校诊所压力小 · 最多 2 层'],[1,'中密度','住宅与公寓 · ≤5 层','花园住宅与城市公寓：人口与满意度均衡 · 最多 5 层'],
 [5,'高密度','高层公寓 · ≤10 层','高层公寓：同样占地住得最多、税收最高，但待业和通勤更多，学校诊所容易超负荷 · 最多 10 层'],[6,'商住一体','底商 + 住宅 · ≤4 层','底层商铺、楼上住宅：自带岗位、通勤最短，但住的人比中密度少，要有商业需求才住得满 · 最多 4 层']];
let resZone:Zone=1;
const zoneFor=(t:Tool):Zone|undefined=>t==='zoneR'?resZone:t==='zoneC'?2:t==='zoneI'?3:undefined;
// Indexed by zone: none, medium residential, commercial, industrial, low residential, high residential, mixed-use.
const ZONE_COLOR=[0,0x6cc497,0x86a5e8,0xf2b84b,0xaedb8c,0x3f9f86,0xb595dd];
// Info layers: value read from the analysis, and whether high is good.
type Layer='none'|'traffic'|'happiness'|'pollution'|'noise'|Exclude<ServiceKind,'utility'>;
const LAYERS:[Layer,string][]=[['none','无'],['traffic','交通拥堵'],['happiness','满意度'],['pollution','污染'],['noise','噪音'],...SERVICE_KINDS.filter(k=>k!=='utility').map(k=>[k,`${SERVICES[k].label}覆盖`] as [Layer,string])];
// Rail icons: one line-icon set (24×24, round 1.8px strokes in currentColor) so every entry reads alike.
const svg=(d:string)=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON={
 people:svg('<circle cx="9" cy="8" r="3"/><path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5"/><circle cx="17" cy="9" r="2.3"/><path d="M15.8 14.2c2.3.2 4 1.9 4.6 4.8"/>'),
 heart:svg('<path d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z"/>'),
 swap:svg('<path d="M4 8h14M14.5 4.5 18 8l-3.5 3.5M20 16H6M9.5 12.5 6 16l3.5 3.5"/>'),
 bolt:svg('<path d="M13 3 5.5 13.5H12L11 21l7.5-10.5H12z"/>'),
 cloud:svg('<path d="M7.5 18a4 4 0 0 1-.6-8A5.5 5.5 0 0 1 17.5 9.5 3.6 3.6 0 0 1 17 18z"/>'),
 sound:svg('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
 shield:svg('<path d="M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6z"/><path d="m9 12 2 2 4-4"/>'),
 flame:svg('<path d="M12 20.5c-3.6 0-6-2.4-6-5.6 0-3.5 3-5.4 3.6-9.4 2.4 1.4 3.9 3.6 4.1 5.8.8-.6 1.4-1.6 1.6-2.7 1.7 1.6 2.7 3.8 2.7 6.3 0 3.2-2.4 5.6-6 5.6z"/>'),
 book:svg('<path d="M12 6.5C10.3 5.2 7.8 4.5 4.5 4.5v13c3.3 0 5.8.7 7.5 2 1.7-1.3 4.2-2 7.5-2v-13c-3.3 0-5.8.7-7.5 2zM12 6.5v13"/>'),
 cross:svg('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>'),
 tree:svg('<path d="M12 3.5 6 12h3l-3.5 5h13L15 12h3z"/><path d="M12 17v3.5"/>'),
 eye:svg('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>'),
 eyeOff:svg('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/><path d="M4 4l16 16"/>'),
};
const LAYER_ICON:Record<Layer,string>={none:'',traffic:ICON.swap,happiness:ICON.heart,pollution:ICON.cloud,noise:ICON.sound,police:ICON.shield,fire:ICON.flame,school:ICON.book,clinic:ICON.cross,park:ICON.tree};
// Left info rail: [value id, icon, label, click action — a layer or nothing]. Below it, one compact button per remaining info layer.
const INFO_RAIL:[string,string,string,string][]=[['jobs',ICON.people,'居民 / 岗位供给',''],['mood',ICON.heart,'满意度 · 点击看图层','layer:happiness'],['commute',ICON.swap,'平均通勤 · 点击看交通','layer:traffic'],['power',ICON.bolt,'水电 · 需求 / 供给能力','']];
const RAIL_LAYERS=LAYERS.filter(([k])=>!['none','happiness','traffic'].includes(k));
const BAD_HIGH=new Set<Layer>(['pollution','noise','traffic']);
document.querySelector<HTMLDivElement>('#app')!.innerHTML=`
 <main id="scene" aria-label="等距城市画布"></main>
 <header class="topbar"><div class="hud" role="group" aria-label="城市概况"><span id="date" class="date"></span><span id="clock" class="clock" title="时间 · 季节 · 天气"></span>
 <div class="speeds seg" role="group" aria-label="游戏速度">${[1,2,3].map(i=>`<button data-speed="${i}" aria-pressed="${i===1}" class="${i===1?'active':''}">${SPEED_GLYPH[i]}</button>`).join('')}</div></div>
 <div class="top-actions">
 <button id="btn-settings" class="chip" aria-pressed="false" aria-controls="drawer-settings">设置</button>
 <button id="sound" class="chip round" aria-label="声音" aria-pressed="true">♪</button><button id="help" class="chip round" aria-label="操作说明">?</button><button id="hide-ui" class="chip round" aria-label="隐藏界面 · H" title="隐藏界面 · H" aria-pressed="false">${ICON.eye}</button></div></header>
 <nav class="info-rail" aria-label="城市信息">${INFO_RAIL.map(([id,icon,label,act])=>`<button type="button" id="rail-${id}" class="info-btn" data-info="${act}" aria-label="${label}"><span class="info-icon" aria-hidden="true">${icon}</span><b id="${id}">—</b><span class="info-tip">${label}</span></button>`).join('')}
 <hr class="rail-sep">${RAIL_LAYERS.map(([k,n])=>`<button type="button" class="info-btn layer-btn" data-info="layer:${k}" aria-pressed="false" aria-label="${n}图层"><span class="info-icon" aria-hidden="true">${LAYER_ICON[k]}</span><span class="info-tip">${n}</span></button>`).join('')}</nav>
 <div class="layer-legend" id="layer-legend" hidden><b id="layer-legend-name"></b><span>低</span><i></i><span>高</span><small id="layer-legend-note"></small></div>
 <aside id="drawer-finance" class="drawer" hidden aria-label="财政"><div class="panel-title">财政 · 税率与预算</div><button type="button" class="icon-btn close" data-close-drawer aria-label="关闭">✕</button>
 ${(['r','c','i'] as const).map((k,i)=>`<label class="slider"><span>${['住宅税','商业税','工业税'][i]}</span><input type="range" min="0" max="20" step="1" data-tax="${k}"><b id="tax-${k}"></b></label>`).join('')}
 <label class="slider"><span>服务预算</span><input type="range" min="50" max="150" step="10" id="budget"><b id="budget-v"></b></label>
 <div class="ledger" id="ledger"></div>
 <details class="trends-box" id="trends"><summary>近 12 个月趋势</summary><div id="trend-body"></div></details></aside>
 <aside id="drawer-settings" class="drawer" hidden aria-label="存档与设置"><div class="panel-title">存档与设置</div><button type="button" class="icon-btn close" data-close-drawer aria-label="关闭">✕</button>
 <label class="row city-name-row">城市名称 <input id="city-name" type="text" maxlength="24" placeholder="未命名街区" autocomplete="off"></label>
 <div class="row"><button id="save" class="btn-text">⇩ 存档</button><button id="export" class="btn-text" title="把当前城市导出为文件">⇪ 导出</button><button id="import" class="btn-text" title="从文件导入城市">⇫ 导入</button><button id="shot" class="btn-text" title="隐藏界面后导出画面 PNG">⎙ 截图</button></div>
 <input type="file" id="import-file" accept=".json,application/json" hidden>
 <ul class="slots" id="slots" aria-label="存档列表"></ul><p class="note">应急档在替换城市（新城市 / 示例街区 / 读档 / 导入）前自动写入。</p>
 <div class="row"><button id="new" class="btn-text">◇ 新城市</button><button id="demo" class="btn-text">◈ 示例街区</button></div>
 <div class="row"><button id="grid" class="btn-text" aria-pressed="false">▦ 网格</button><button id="reset" class="btn-text">◎ 回到中心</button></div>
 <div class="row"><button id="daynight" class="btn-text" aria-pressed="true">☾ 昼夜交替</button><button id="guide-again" class="btn-text">✎ 新手引导</button></div>
 <p class="note soft">切换城市会替换当前未存档的进度。</p></aside>
 <div id="debug-panel" hidden><div class="eyebrow">调试 · F3 关闭</div><p id="perf">正在测量…</p><button id="stress" class="btn-text">载入密集测试城</button></div>
 <section id="guide" hidden aria-live="polite"><div class="guide-head"><span id="guide-step"></span><button id="guide-skip" class="btn-text" aria-label="跳过引导">跳过</button></div><b id="guide-title"></b><p id="guide-body"></p></section>
 <div id="banner" role="status" hidden><small>里程碑</small><b id="banner-name"></b><span id="banner-line"></span><em id="banner-reward"></em></div>
 <div class="notices"><div id="toast" role="status" hidden></div><div id="alerts" class="alerts" hidden aria-live="polite"></div>
 <section id="blockers" class="blockers" hidden aria-label="增长阻碍"><div class="blockers-head"><b>增长阻碍</b><small>按影响排序 · ‹ › 轮流定位</small><button type="button" class="icon-btn close" id="blockers-close" aria-label="关闭">✕</button></div><ul id="blocker-list"></ul></section></div>
 <div class="dock">
 <section class="tool-context" aria-label="当前工具"><div class="tool-context-head"><b id="tool-name">浏览</b><span id="tool-hint">拖动画面探索</span></div>
 <div class="services densities" id="densities" hidden>${DENSITIES.map(([z,n,d])=>`<button class="tile" data-density="${z}" aria-pressed="false"><b><i class="swatch z${z}"></i>${n}</b><span>${d}</span></button>`).join('')}</div>
 <div class="services" id="services" hidden>${SERVICE_KINDS.map(k=>`<button class="tile" data-service="${k}" title="${SERVICES[k].desc}" aria-pressed="false"><b>${SERVICES[k].label}</b><span>¥${SERVICES[k].cost.toLocaleString('zh-CN')} · 月 ¥${SERVICES[k].upkeep}</span></button>`).join('')}</div></section>
 <div class="dock-row"><div class="dock-left"><section class="city-box" aria-label="居民与城市进度"><div class="city-pop"><span class="info-icon" aria-hidden="true">${ICON.people}</span><b id="pop">0</b><small>居民</small></div><div class="milestone"><div class="ms-head"><b id="ms-name"></b><span id="ms-count"></span></div><div class="meter"><i id="ms-fill"></i></div><small id="ms-next"></small></div></section><section class="demand-box" aria-label="城市需求"><div class="eyebrow">城市需求</div><div class="demand">${['住宅','商业','工业'].map((n,i)=>`<div class="bar" data-z="${i+1}" tabindex="0"><span>${n}</span><div class="meter axis"><i id="d${i}"></i></div></div>`).join('')}</div></section></div>
 <nav class="toolbar" aria-label="建造工具"><div class="tool-group">${TOOLS.map((k,i)=>`<button data-tool="${k}" class="tool" aria-pressed="false"><span class="tool-icon">${TOOL_INFO[k].icon}</span><span>${TOOL_INFO[k].label}</span><kbd>${i+1}</kbd></button>`).join('')}</div></nav>
 <button type="button" id="hud-money" class="money-box" title="点击查看税收财政" aria-controls="drawer-finance"><span class="eyebrow">资金</span><b id="money">0</b><small>税收 · 财政 ›</small></button></div></div>
 <div id="cost-tag" hidden></div>
 <div id="demand-tip" class="demand-tip" hidden role="tooltip"></div>
 <aside id="building-card" hidden aria-live="polite"><button type="button" id="card-close" class="icon-btn close" aria-label="关闭">✕</button><div id="card-body"></div></aside>
 <dialog id="confirm-dialog"><h2 id="confirm-title">确认</h2><p id="confirm-body"></p><div class="choices" id="confirm-choices"></div></dialog>
 <dialog id="help-dialog"><h2>欢迎来到梦城</h2><p>新城市先在大道边建一座「水电站」（公共工具），没有水电的分区不会生长。水电沿道路送到所有临街建筑，每座水电站供给有限，需求超过供给时入住率和满意度下降、新建筑停止生长，需要再建一座。然后用「道路」拖出街道，用住宅、商业、工业刷子框选道路两侧 3 格内的空地。住宅区可选低密度（独栋小屋，最多 2 层）、中密度、高密度（高层公寓，最多 10 层）或商住一体（底层商铺、楼上住宅，同时带来居民和商业岗位）。</p><p>派出所、消防站、小学、诊所、公园沿道路网覆盖周边，覆盖越好地价和满意度越高；工业带来污染和噪音。满意度低时居民会搬走，长期空置的建筑会被废弃。左侧栏可直接切换污染、噪音、满意度和各设施覆盖图层，再点一次关闭；⚡ 显示水电需求 / 供给能力。</p><p>点击底栏右侧的「资金」可调住宅、商业、工业税率和服务预算：加税增加收入但压低需求和满意度，预算影响覆盖半径和维护费。每月按税收结算。</p><p>居民达到 50、150、400、1000、2000 人时到达新的里程碑，解锁派出所与消防站、小学与诊所、4 层以上的公寓，并获得一笔建设奖励。街区之后会出现通勤、经营、绿化等非人口目标；设置里可改城市名并用「截图」留下干净画面。</p><p>浏览工具拖动画面，点击建筑查看详情；其他工具下按住空格、右键或中键拖动。滚轮缩放。方向键或 WASD 平移。数字 1–8 切换工具，空格或 P 暂停，G 网格，M 静音，Ctrl+Z 撤销，Esc 浏览。地图上的 ⚡ / 🏚️ 标记没有水电或已空置的建筑，顶栏会汇总提醒。悬停底栏左侧的需求条可看原因。新城市 / 示例 / 读档前会确认并自动存应急档。每月自动存档。</p><button id="close-help" class="btn primary">开始建造</button></dialog>
 <dialog id="welcome"><h2>欢迎来到梦城</h2><p>一座慢慢长大的小城：铺路、划区、建公共设施，居民会自己搬来。秋天银杏会变黄，傍晚窗户一扇扇亮起来。</p><div class="choices"><button id="start-guided" class="btn primary">从一片空地开始 <small>带新手引导</small></button><button id="start-demo" class="btn">先逛逛银杏街区 <small>已经建好的示例</small></button></div></dialog>
 <dialog id="event-dialog"><small class="eyebrow">城市小事</small><h2 id="event-title"></h2><p id="event-body"></p><div class="choices" id="event-choices"></div></dialog>`;
const sound=new Sound();
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
// Declared early: the alerts bar reads it on the first snapshot (see syncSoftEvent).
const eventDlg=$<HTMLDialogElement>('#event-dialog');let eventDeferred:string|null=null;
// 桌面版 CSP 禁止 new Function / eval：那时 Pixi 需要 pixi.js/unsafe-eval 兼容模块，且必须在渲染器初始化前加载（#44）。
// 只在 eval 真被禁止时加载：兼容路径更慢（Pixi 文档注明有性能代价），能用 eval 的浏览器保留 Pixi 生成的代码。
const evalAllowed=(()=>{try{return new Function('return true')()===true;}catch{return false;}})();
if(!evalAllowed)await import('pixi.js/unsafe-eval');
// ?e2e (browser regression runs, e2e/fixtures.ts): no canvas MSAA. CI renders WebGL in software, where antialiasing every frame
// is the main cost and makes each page step take seconds; the tests check state, not pixels.
const app=new Application();await app.init({resizeTo:window,backgroundAlpha:0,antialias:!new URLSearchParams(location.search).has('e2e'),resolution:Math.min(devicePixelRatio,2),autoDensity:true});
$('#scene').appendChild(app.canvas);
// Cars sit between ground and buildings: buildings never stand on roads, so only shadows (correctly) fall over them.
// Lamp light pools sit on the ground untinted, so they glow when the scene darkens; fx (birds, leaves, cloud shadows) floats above the city; sky (rain, snow) is in screen space.
// Ground, lamp pools and info layers are cached per 32×32 chunk (see paintGround); `ground`/`lamps` point at the chunk being painted.
const world=new Container(),groundLayer=new Container(),lampLayer=new Container(),infoLayer=new Container(),cars=new Graphics(),objects=new Container(),fx=new Graphics(),overlay=new Graphics(),markers=new Graphics(),sky=new Graphics();world.addChild(groundLayer,lampLayer,infoLayer,cars,objects,fx,overlay,markers);
let ground=new Graphics(),lamps=new Graphics();
const vehicles=new Vehicles(cars),ambience=new Ambience(fx,sky);app.stage.addChild(world,sky);
const cache=new ArtCache(app);
const facadeOf=()=>sim.facade===1;
let city=createDemo(),sim:SimState=freshSim(city),tool:Tool='select',grid=false,hover:Point|null=null,speed=1,lastSpeed=1,stress=false;
let serviceKind:ServiceKind='utility',layer:Layer='none',analysis:Analysis|null=null,layerBeforeService:Layer='none';
let coveragePreview:{kind:ServiceKind;cov:Float32Array;gain:Float32Array}|null=null,previewKey='',previewChunks=new Set<number>(),selectedId:number|null=null;
let pointer:{x:number;y:number}={x:0,y:0};

let camera={x:innerWidth*.5,y:innerHeight*.52-city.size*16,zoom:1};
// by/h: the sprite's resting y and texture height, for the grow-in animation.
type Shown={sprite:Sprite;flag:Sprite|null;flags:Texture[]|null;lit:Sprite|null;key:string;by:number;h:number};
const sprites=new Map<number,Shown>();let ordered:Building[]=[];
let season:Season=seasonOf(0),tint=0xffffff,night=0;
function freshSim(c:City){const s=newState(7),k=census(c);s.demand=computeDemand(k,s.taxes,s.happiness);s.pop=k.pop;s.jobs=k.cJobs+k.iJobs;s.milestone=levelFor(s.pop);return s;}
// --- Simulation worker --------------------------------------------------------
// The worker owns the authoritative city and steps it on a fixed tick. Edits apply here at once (prediction) and are sent along;
// the worker answers each with its own result (EditAck, see confirm.ts), which decides the status line and the undo history.
// Snapshots older than the last edit we sent are stale, so only their events (sounds, milestones) are used; snapshots and acks
// from before the latest load belong to the previous city and are dropped.
const worker=new Worker(new URL('./sim.worker.ts',import.meta.url),{type:'module'});
const ledger=new EditLedger();
const post=(m:ToHost)=>worker.postMessage(m);
function edit(e:Edit,undoing?:UndoEntry):EditResult{const r=applyEdit(city,sim,e);post({type:'edit',seq:ledger.send(e,r,undoing),edit:e});return r;}
function loadWorker(){post({type:'load',seq:ledger.load(),city:city.serialize(),sim:structuredClone(sim)});}
// Saves take the worker's authoritative state (every edit sent before the request applied or refused), not the mirror.
let dumpId=0;const dumps=new Map<number,(d:DumpReply)=>void>();
function dumpWorker():Promise<Dump>{const gen=ledger.loadSeq,id=++dumpId;return new Promise((resolve,reject)=>{
 const timer=window.setTimeout(()=>{dumps.delete(id);reject(new Error('dump timeout'));},8000);
 dumps.set(id,d=>{clearTimeout(timer);resolve({gen,game:{city:d.city,sim:d.sim,savedAt:Date.now()}});});post({type:'dump',id});});}
const reportSave=(r:SaveReport)=>{const t=saveText(r,dateLabel);if(t)(r.ok?status:fail)(t);if(!$('#drawer-settings').hidden)refreshSaveInfo();};
const saves=new SaveManager(saveStore,dumpWorker,()=>ledger.loadSeq,reportSave);
// Render-side interpolation between fixed ticks: HUD numbers ease from the previous day's values, new buildings grow in.
const lerp={pop:0,money:0,fromPop:0,fromMoney:0,at:0,ms:500};
const born=new Map<number,number>();
let workerStepMs=0,snapshots=0,applyMs=0;
worker.onmessage=(e:MessageEvent<FromHost>)=>{
 if(e.data.type==='ack'){onAck(e.data);return;}
 if(e.data.type==='dump'){dumps.get(e.data.id)?.(e.data);dumps.delete(e.data.id);return;}
 const s=e.data,use=ledger.snapshot(s.seq);if(use==='old-city')return;
 const ev=s.events;snapshots++;
 if(ev.grown)sound.grow();
 for(const m of ev.milestones)celebrate(m);
 for(const g of ev.goals){status(`目标「${g.name}」达成：${g.line}（+¥${g.reward.toLocaleString('zh-CN')}）`);sound.milestone();if(g.facade){for(const s of sprites.values()){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();}sprites.clear();changed();}}
 if(ev.monthEnd&&s.sim.lastIncome>s.sim.lastUpkeep)sound.coin();
 // A month end in any snapshot of this city makes an auto-save due, even when the snapshot itself is stale (see saving.ts).
 if(ev.monthEnd)saves.monthEnd();
 if(use==='stale')return;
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
 mapChanged();refreshBuildingCard();simChanged();syncSoftEvent();applyMs=performance.now()-now;
};
const ease=(t:number)=>t>=1?1:1-(1-t)**3;
const lerpT=()=>ease(Math.min(1,(performance.now()-lerp.at)/lerp.ms));
const shownPop=()=>Math.round(lerp.fromPop+(sim.pop-lerp.fromPop)*lerpT());
const shownMoney=()=>lerp.fromMoney+(sim.money-lerp.fromMoney)*lerpT();
// Notices sit under the top-right buttons, above the alerts, and fade out 5 s after the latest one; once faded they collapse.
let toastTimer=0;
const hideToast=(t:HTMLElement)=>{t.classList.remove('show');toastTimer=window.setTimeout(()=>{t.hidden=true;},600);};
const status=(s:string)=>{const t=$('#toast');clearTimeout(toastTimer);t.textContent=s;if(!s){hideToast(t);return;}t.hidden=false;void t.offsetWidth;t.classList.add('show');toastTimer=window.setTimeout(()=>hideToast(t),5000);};
const fail=(s:string)=>{status(s);sound.error();};
const yuan=(n:number)=>`¥${Math.round(n).toLocaleString('zh-CN')}`;
// Population and money ease between simulation ticks; written every frame, touched only when the text changes.
let hudText='';
function hudFrame(){const p=shownPop(),m=shownMoney(),t=`${p}|${Math.round(m)}`;if(t===hudText)return;hudText=t;
 $('#pop').textContent=p.toLocaleString('zh-CN');$('#money').textContent=yuan(m);$('#money').classList.toggle('negative',m<0);}
const kilo=(v:number)=>v>=1000?`${(v/1000).toFixed(v>=10000?0:1)}k`:String(v);
function updateHud(){
 $('#mood').textContent=sim.pop?`${Math.round(sim.happiness*100)}%`:'—';
 $('#commute').textContent=sim.commute?`${Math.round(sim.commute)}分`:'—';
 for(const k of ['r','c','i'] as const){$<HTMLInputElement>(`[data-tax="${k}"]`).value=String(sim.taxes[k]);$(`#tax-${k}`).textContent=`${sim.taxes[k]}%`;}
 $<HTMLInputElement>('#budget').value=String(Math.round(sim.budget*100));$('#budget-v').textContent=`${Math.round(sim.budget*100)}%`;
 const L=sim.ledger;$('#ledger').innerHTML=sim.day<30?'<span>第一个月结束后显示账目</span>':`<span>税收</span><b>+${yuan(L.tax)}</b><span>道路维护</span><b>−${yuan(L.roads)}</b><span>公共设施</span><b>−${yuan(L.services)}</b><span>树木养护</span><b>−${yuan(L.trees)}</b>`;
 hudFrame();
 $('#date').textContent=dateLabel(sim.day);$('#jobs').textContent=`${sim.pop}/${sim.jobs}`;
 {const t=jobsTip(sim.pop,analysis?.traffic.employment);$('#rail-jobs .info-tip').textContent=t;$('#rail-jobs').setAttribute('aria-label',t);}
 const u=analysis?.utility;$('#power').textContent=u?`${kilo(u.demand)}/${kilo(u.capacity)}`:'—';$('#rail-power').classList.toggle('warn',!!u&&u.demand>u.capacity);
 [sim.demand.r,sim.demand.c,sim.demand.i].forEach((v,i)=>{const e=$(`#d${i}`);e.style.width=`${Math.abs(v)*50}%`;e.style.left=v>=0?'50%':`${50-Math.abs(v)*50}%`;e.classList.toggle('neg',v<0);});
 const m=MILESTONES[sim.milestone],next=MILESTONES[sim.milestone+1];
 $('#ms-name').textContent=m.name;$('.city-box').title=`${sim.cityName} · ${m.line}`;const nameEl=$('#city-name') as HTMLInputElement;if(nameEl && document.activeElement!==nameEl)nameEl.value=sim.cityName===DEFAULT_CITY_NAME?'':sim.cityName;
 $('#ms-fill').style.width=next?`${Math.min(100,(sim.pop-m.pop)/(next.pop-m.pop)*100)}%`:'100%';
 $('#ms-count').textContent=next?`${sim.pop} / ${next.pop}`:'';$('#ms-next').textContent=next?`下一站「${next.name}」`:'所有里程碑都达成了';
 $('#ms-next').title=next?.unlocks.length?`解锁${next.unlocks.map(u=>UNLOCK_LABEL[u]).join('、')}`:'';
 updateGuide();
}

// —— M6 batch 3: alerts, problem markers, demand tips, WASD; #28: growth blockers and locating ——
let problems:Problem[]=[];
let problemKey='';
let blockers:Blocker[]=[],blockersOf:Analysis|null=null;
// Where each alert / blocker last pointed, so repeated clicks step through every spot; and the spot being shown.
const cursor=new Map<string,number>();
let focus:{spot:Spot;at:number}|null=null,selectedLot:{x:number;y:number}|null=null;
function visibleRect(){const top=document.querySelector('.topbar')!.getBoundingClientRect().bottom,dock=document.querySelector('.dock')!.getBoundingClientRect().top,rail=document.querySelector('.info-rail')!.getBoundingClientRect().right;
 const r={x0:Math.min(rail,innerWidth/3),y0:top,x1:innerWidth,y1:Math.max(top+120,dock)},panel=$('#blockers');
 // Keep the located spot out from under the open blockers panel: beside it on wide screens, in the taller free band above / below it on narrow ones.
 if(!panel.hidden){const p=panel.getBoundingClientRect();
  if(p.width<(r.x1-r.x0)*.6)r.x1=Math.max(r.x0+160,p.left);
  else if(p.top-r.y0>=r.y1-p.bottom)r.y1=Math.max(r.y0+80,p.top);else r.y0=Math.min(r.y1-80,p.bottom);}
 return r;}
function locate(spot:Spot,what:string){
 camera=centerOn(spot,visibleRect(),camera.zoom);focus={spot,at:performance.now()};
 const b=spot.id!=null?city.buildings.get(spot.id):undefined;if(b)showBuildingCard(b);else if(!showLotCard(spot.tx,spot.ty))hideBuildingCard();
 paintProblems();render();status(`已定位：${what}`);
}
function step(key:string,n:number,dir:1|-1){const i=cursor.has(key)?cycle(cursor.get(key)!,n,dir):dir===1?0:n-1;cursor.set(key,i);return i;}
function problemSpot(p:Problem):Spot{return {x:p.x,y:p.y,w:p.w,d:p.d,tx:p.x,ty:p.y,id:p.id,tiles:1};}
function updateAlerts(){
 problems=collectProblems(city,analysis);
 if(analysis&&analysis!==blockersOf){blockersOf=analysis;blockers=growthBlockers(city,sim,analysis);}
 else if(!analysis)blockers=[];
 const sum=summarizeProblems(problems),nb=blockers.length,ng=openGoals(sim).length;
 const ne=sim.pendingEvent&&!eventDlg.open?sim.pendingEvent:'';
 const box=$('#alerts');
 // Rebuilt only when the chips' markup changes (not on every snapshot), so a chip under the pointer stays clickable.
 const bits:string[]=[];
 if(sum.noUtility)bits.push(`<button type="button" class="chip warn" data-alert="noUtility" title="点击轮流定位每一处">⚡ ${sum.noUtility} 处无水电</button>`);
 if(sum.abandoned)bits.push(`<button type="button" class="chip bad" data-alert="abandoned" title="点击轮流定位每一处">🏚 ${sum.abandoned} 栋空置</button>`);
 if(nb)bits.push(`<button type="button" class="chip" data-alert="blockers" aria-controls="blockers" aria-pressed="${!$('#blockers').hidden}" title="城市为什么不再增长">◔ 增长阻碍 ${nb}</button>`);
 if(ne)bits.push(`<button type="button" class="chip warn" data-alert="event" title="有一件城市小事等你决定，点击处理">✉ 城市小事待处理</button>`);
 if(ng)bits.push(`<button type="button" class="chip" data-alert="goals" title="点击查看进行中的街区目标">◎ 目标 ${ng}</button>`);
 const key=bits.join('');
 if(key!==problemKey){
  problemKey=key;
  box.innerHTML=bits.join('');
  box.hidden=!bits.length;
  box.querySelectorAll<HTMLButtonElement>('[data-alert]').forEach(b=>b.onclick=()=>{
   const kind=b.dataset.alert!;
   if(kind==='blockers'){toggleBlockers();return;}
   if(kind==='event'){reopenSoftEvent();return;}
   if(kind==='goals'){const open=openGoals(sim);status(open.length?open.map(g=>`「${g.name}」${g.hint}`).join(' · '):'当前没有进行中的目标。');return;}
   const list=problems.filter(x=>x.kind===kind);if(!list.length)return;
   const i=step(`alert:${kind}`,list.length,1),p=list[i];
   locate(problemSpot(p),`${p.label} · ${kind==='noUtility'?'没有水电':'空置 / 废弃边缘'}（${i+1} / ${list.length}）`);
  });
 }
 if(!$('#blockers').hidden)renderBlockers();
 paintProblems();
}
let blockersHtml='';
function renderBlockers(){
 const list=$('#blocker-list');
 const html=blockers.length?blockers.map((b,k)=>{const n=b.spots.length,i=cursor.get(`blocker:${b.key}:${b.zone??0}`);
  return `<li data-k="${k}"><div class="blocker-text"><b>${b.title}</b><small>${b.hint}</small></div>${n?`<div class="blocker-nav seg"><button type="button" data-dir="-1" aria-label="上一处">‹</button><span>${i==null?`${n} 处`:`${i+1} / ${n}`}</span><button type="button" data-dir="1" aria-label="下一处">›</button></div>`:''}</li>`;}).join('')
  :'<li class="none">暂无明显阻碍：需求、道路、水电和岗位都跟得上。</li>';
 if(html===blockersHtml)return;blockersHtml=html;list.innerHTML=html;
 list.querySelectorAll<HTMLButtonElement>('[data-dir]').forEach(btn=>btn.onclick=()=>{
  const b=blockers[Number(btn.closest('li')!.dataset.k)];if(!b||!b.spots.length)return;
  const i=step(`blocker:${b.key}:${b.zone??0}`,b.spots.length,Number(btn.dataset.dir) as 1|-1);
  locate(b.spots[i],`${b.title}（${i+1} / ${b.spots.length}）`);renderBlockers();
 });
}
function toggleBlockers(open=$('#blockers').hidden){$('#blockers').hidden=!open;blockersHtml='';if(open)renderBlockers();document.querySelector('[data-alert="blockers"]')?.setAttribute('aria-pressed',String(open));}
$('#blockers-close').onclick=()=>toggleBlockers(false);

// Static markers in world space (they pan and zoom with the map), redrawn only when a snapshot changes the problem list.
// The located spot gets an outline for a few seconds so it can be found even when zoomed out.
const FOCUS_MS=4000;
function paintProblems(){
 markers.clear();
 if(focus&&performance.now()-focus.at<FOCUS_MS){const {x,y,w,d}=focus.spot,c=[iso(x,y),iso(x+w,y),iso(x+w,y+d),iso(x,y+d)];
  markers.poly(c.flatMap(p=>[p.x,p.y])).fill({color:0xf0c24a,alpha:.18}).stroke({color:0xd08a2a,width:3/Math.max(.3,camera.zoom),alpha:.95});}
 else focus=null;
 for(const p of problems){
  const cx=p.x+p.w/2,cy=p.y+p.d/2,o=iso(cx,cy);
  const y=o.y-28;
  // Disc + glyph
  markers.circle(o.x,y,9).fill({color:p.kind==='noUtility'?0xf0c24a:0xc47a6a,alpha:.95}).stroke({color:0x6e5e66,width:1.5,alpha:.55});
  markers.circle(o.x,y,3.2).fill({color:0xffffff,alpha:.9});
  if(p.kind==='noUtility'){
   markers.moveTo(o.x-3.5,y-5).lineTo(o.x,y+5).lineTo(o.x+3.5,y-5).stroke({color:0x5a4a18,width:1.6});
  }else{
   markers.rect(o.x-3,y-3.5,6,7).stroke({color:0x5a3030,width:1.4});
  }
 }
}
window.setInterval(()=>{if(focus&&performance.now()-focus.at>=FOCUS_MS)paintProblems();},1000);
// Monthly trends in the finance drawer: rebuilt only when a month is added (not per frame or per snapshot).
let trendKey='';
function refreshTrends(){const h=sim.history,k=`${h.length}|${h[h.length-1]?.day??-1}|${sim.historyFrom}|${cityVersion}`;if(k===trendKey)return;trendKey=k;$('#trend-body').innerHTML=formatTrends(sim);}

// Demand tips: titles refresh on each sim snapshot; an open tip refreshes with them. The tip lives outside the demand box
// (whose backdrop-filter would clip it) and is placed with position:fixed above the demand box.
let demandTipFor:HTMLElement|null=null;
function refreshDemandTips(){
 const k=census(city),tips=[1,2,3].map(z=>explainDemand(z as 1|2|3,k,sim.taxes,sim.happiness,sim.demand,sim));
 document.querySelectorAll<HTMLElement>('.demand .bar').forEach((el,i)=>{ el.setAttribute('aria-label', tips[i].title); });
 if(demandTipFor)showDemandTip(demandTipFor);
}
function showDemandTip(el:HTMLElement){
 demandTipFor=el;
 const z = Number(el.dataset.z) as 1|2|3;
 const tip = explainDemand(z, census(city), sim.taxes, sim.happiness, sim.demand, sim);
 const box = $('#demand-tip');
 box.hidden = false;
 box.innerHTML = `<b>${tip.title}</b><ul>${tip.lines.map(l=>`<li>${l}</li>`).join('')}</ul>`;
 // Opens upward from the demand box beside the toolbar, left-aligned with it and kept on screen.
 const panel=document.querySelector('.demand-box')!.getBoundingClientRect(),w=box.offsetWidth,h=box.offsetHeight;
 box.style.left=`${Math.round(Math.max(10,Math.min(innerWidth-w-10,panel.left)))}px`;
 box.style.top=`${Math.round(Math.max(8,panel.top-h-8))}px`;
}
function hideDemandTip(){ demandTipFor=null; $('#demand-tip').hidden = true; }
// Everything derived from the simulation (problem list, alert chips, markers, demand tips) refreshes per snapshot,
// not per frame or per render.
function simChanged(){updateAlerts();refreshDemandTips();refreshTrends();}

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
 if(t.waitForTime&&!speed)document.querySelector(`[data-speed="${lastSpeed}"]`)?.classList.add('guide-pulse');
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
 if(!isRoad(x,y-1))line(ground,iso(x,y),iso(x+1,y),0xcbbfae,1.4);
 if(!isRoad(x-1,y))line(ground,iso(x,y),iso(x,y+1),0xcbbfae,1.4);
 if(!isRoad(x,y+1))line(ground,iso(x,y+1),iso(x+1,y+1),0xcbbfae,1.4);
 if(!isRoad(x+1,y))line(ground,iso(x+1,y),iso(x+1,y+1),0xcbbfae,1.4);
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
 for(let i=0;i<S*S;i++){const code=city.roads[i]|city.zones[i]<<1|(city.cells[i]?16:0);if(code===shadow[i])continue;shadow[i]=code;any=true;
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
  ground.poly(pts.flatMap(t=>[t.x,t.y])).fill(road?0xe0d8cb:sidewalk?L.walk:L.ground);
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
 const m=layer==='traffic'?null:isCov?(prev?.cov??a?.coverage[layer as ServiceKind]??null):a?a[layer as 'happiness'|'pollution'|'noise']:null;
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
const SHIRTS=[0xdf8a86,0x8496c4,0x76b094,0xeabf6c,0xa894cc];
function person(px:number,py:number,r:()=>number){
 const p=iso(px,py);ground.ellipse(p.x+2,p.y,4,1.6).fill({color:0x7a6258,alpha:.18});
 ground.roundRect(p.x-2.4,p.y-9,4.8,9,1.5).fill(0x6e5e66);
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
  for(const [id,s]of sprites){const bb=city.buildings.get(id);if(!bb||artKey(bb,season,facadeOf())!==s.key){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();sprites.delete(id);}}
  // Season / city change drops old art keys; keep only textures still referenced by remaining sprites (#29).
  cache.retain(new Set([...sprites.values()].map(s=>s.key)));}
 ordered=[];
 for(const e of sortedAll)if(e.x+e.w>=b.x0&&e.x<=b.x1&&e.y+e.d>=b.y0&&e.y<=b.y1)ordered.push(e);
 const list:Sprite[]=[];
 for(const bd of ordered){
  let s=sprites.get(bd.id);const o=iso(bd.x,bd.y);
  if(!s){const art=cache.get(bd,season,facadeOf());s={sprite:new Sprite(art.texture),flag:null,flags:null,lit:null,key:artKey(bd,season,facadeOf()),by:o.y+art.y,h:art.texture.height};s.sprite.position.set(o.x+art.x,o.y+art.y);
   if(art.flags){s.flags=[art.flags[0].texture,art.flags[1].texture];s.flag=new Sprite(s.flags[0]);s.flag.position.set(o.x+art.flags[0].x,o.y+art.flags[0].y);}sprites.set(bd.id,s);}
  if(!s.lit&&night>0){const lit=cache.lit(bd,season,facadeOf());if(lit){s.lit=new Sprite(lit.texture);s.lit.position.set(o.x+lit.x,o.y+lit.y);}}
  list.push(s.sprite);if(s.flag)list.push(s.flag);if(s.lit)list.push(s.lit);
 }
 const kids=objects.children;
 if(kids.length!==list.length||list.some((v,i)=>kids[i]!==v)){objects.removeChildren();if(list.length)objects.addChild(...list);}
 applyLight();
}
// Per-frame light: tint the daytime art, fade lit windows in by night, flutter bunting when zoomed in.
let litShown=false;
// Buildings that appeared in the last simulation tick rise from the ground over about one tick.
// Walkers stand up to ~15px tall, so drawn flat under the buildings (like cars) a lawn or wall behind them hides their bodies.
// Each frame they are slotted into the building order by the same depth key as the building sort, one Graphics per gap.
const walkerPool:Graphics[]=[];
function placeWalkers(){
 for(const g of walkerPool){g.clear();g.parent?.removeChild(g);}
 const spots=vehicles.walkers;if(!spots.length)return;
 const keys=ordered.map(b=>2*(b.x+b.y)+b.w+b.d);
 for(let start=0,used=0;start<spots.length;used++){
  const depth=2*(spots[start].x+spots[start].y);let lo=0,hi=keys.length;
  while(lo<hi){const m=(lo+hi)>>1;if(keys[m]<=depth)lo=m+1;else hi=m;}
  const limit=lo<keys.length?keys[lo]:Infinity;let end=start+1;while(end<spots.length&&2*(spots[end].x+spots[end].y)<limit)end++;
  const g=walkerPool[used]??(walkerPool[used]=new Graphics());g.tint=tint;
  for(let k=start;k<end;k++){const w=spots[k];drawWalker(g,w.x,w.y,w.color,w.walked);}
  const next=lo<ordered.length?sprites.get(ordered[lo].id)?.sprite:undefined;
  if(next?.parent===objects)objects.addChildAt(g,objects.getChildIndex(next));else objects.addChild(g);
  start=end;
 }
}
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
function render(){paintSky();infoLayer.alpha=1;objects.alpha=layer==='none'?1:layer==='traffic'?.6:.35;world.position.set(camera.x,camera.y);world.scale.set(camera.zoom);paintGround();updateObjects();paintHover();updateHud();}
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
// The records live in the ledger and come from the worker's acks, so they always describe the authoritative city.
function undoLast(){
 if(!ledger.requestUndo())return;
 const {entry,dropped}=ledger.takeUndo(),gone=dropped?`已放弃无法撤销的「${dropped.rec.label}」`:'';
 if(!entry){status(gone?`${gone}，没有更早的操作可撤销。`:'没有可撤销的操作。');return;}
 if(gone)status(`${gone}，正在撤销上一步${entry.rec.label}…`);
 const r=edit({t:'undo',rec:entry.rec},entry);if(r.ok){sound.demolish();hideBuildingCard();selectedId=null;previewKey='';mapChanged();}
}
const playSound=(r:EditResult)=>{if(r.sound==='road')sound.road(r.n!);else if(r.sound)sound[r.sound]();};
// Apply an edit locally (instant picture and sound) and in the worker. A local refusal is shown at once; success is announced
// when the worker confirms it (onAck).
function act(e:Edit){const r=edit(e);if(!r.ok&&r.msg)status(r.msg);playSound(r);if(r.ok){hideBuildingCard();selectedId=null;}return r;}
// The worker's verdict on an edit. Where it differs from the prediction, the next snapshot repairs the mirror; here the player
// is told. A refused undo keeps its record (back in its old place) with the reason.
function onAck(a:EditAck){const o=ledger.ack(a);if(o.kind!=='stale')reportAck(o);for(let n=ledger.releaseUndos();n>0;n--)undoLast();}
function reportAck(o:Exclude<AckOutcome,{kind:'stale'}>){
 const {edit:e,result:r,predicted:p}=o;
 if(e.t==='undo'){
  if(o.kind==='confirmed'){status(r.msg??'');if(!p.ok){sound.demolish();hideBuildingCard();}}
  else fail(`${r.msg??'无法撤销。'}记录已保留，再按 Ctrl+Z 会放弃这一条、撤销更早的一步。`);
  return;
 }
 if(!UNDOABLE.has(e.t))return;
 if(o.kind==='confirmed'){if(r.msg)status(r.msg);if(!p.ok)playSound(r);}
 else if(p.ok)fail(`没有成功：${r.msg??'那里在这之前已经变了。'}`);
}
function setLayer(next:Layer,announce=false){layer=next;document.querySelectorAll<HTMLElement>('.info-btn').forEach(b=>{const on=b.dataset.info===`layer:${next}`;b.classList.toggle('active',on);if(b.hasAttribute('aria-pressed'))b.setAttribute('aria-pressed',String(on));});
 const note=$('#layer-legend-note');note.textContent=next==='none'?'':BAD_HIGH.has(next)?'偏高更差':'偏高更好';$('#layer-legend-name').textContent=LAYERS.find(([k])=>k===next)?.[1]??'';$('#layer-legend').hidden=next==='none';
 if(announce&&next!=='none'){const name=LAYERS.find(([k])=>k===next)?.[1]??next;status(`信息图层：${name}`);}
 // Invalidate chunk info paint cache.
 for(const c of chunks){c.infoOf=null;}render();
}
function selectService(k:ServiceKind){serviceKind=k;document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>{const on=b.dataset.service===k;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});$('#tool-hint').textContent=`${SERVICES[k].desc} · ${k==='utility'?`供给 ${Math.round(UTILITY_CAPACITY*sim.budget)} · 沿道路送到所有临街建筑`:`覆盖沿道路 ${SERVICES[k].radius} 格`} · ¥${SERVICES[k].cost.toLocaleString('zh-CN')} · 月维护 ¥${SERVICES[k].upkeep}`;if(tool==='service'){setLayer(k==='utility'?'none':k);updateServicePreview();}paintHover();}
function selectDensity(z:Zone){resZone=z;document.querySelectorAll<HTMLButtonElement>('[data-density]').forEach(b=>{const on=Number(b.dataset.density)===z;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
 const [,n,,d]=DENSITIES.find(([k])=>k===z)!;$('#tool-hint').textContent=`${n} · ${d}`;paintHover();}
document.querySelectorAll<HTMLButtonElement>('[data-density]').forEach(b=>b.onclick=()=>{sound.click();selectDensity(Number(b.dataset.density) as Zone);if(tool!=='zoneR')selectTool('zoneR');});
document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>b.onclick=()=>{sound.click();selectService(b.dataset.service as ServiceKind);if(tool!=='service')selectTool('service');});
document.querySelectorAll<HTMLInputElement>('[data-tax]').forEach(i=>i.oninput=()=>{edit({t:'taxes',taxes:{...sim.taxes,[i.dataset.tax as 'r'|'c'|'i']:Number(i.value)}});updateHud();});
$<HTMLInputElement>('#budget').oninput=e=>{edit({t:'budget',budget:Number((e.target as HTMLInputElement).value)/100});updateHud();};
let drag:{start:Point;end:Point}|null=null,picked:Building|undefined;
function showCostTag(tag:{text:string;bad:boolean}|null){const el=$('#cost-tag');if(!tag){el.hidden=true;return;}el.hidden=false;el.textContent=tag.text;el.classList.toggle('bad',tag.bad);el.style.left=`${pointer.x+18}px`;el.style.top=`${pointer.y+18}px`;}
// Recomputed only when the hovered cell (or tool / map / budget) changes. The preview is the coverage the simulation will have
// once the facility stands: same load-scaled function, with the planned site's reach and capacity (servicePreview). The current
// coverage and road distances it compares against are cached per map version, so a hover costs one coverage pass; only chunks
// whose cells change (now or on the previous cell) repaint their info layer.
let previewBase:{key:string;dist:Uint8Array;cur:Float32Array}|null=null;
function updateServicePreview(){
 if(tool!=='service'||!hover||serviceKind==='utility'){clearServicePreview();return;}
 const key=`${serviceKind}:${hover.x},${hover.y}:${cityVersion}:${sim.budget}`;if(key===previewKey)return;previewKey=key;
 const bk=`${serviceKind}:${cityVersion}:${sim.budget}`;
 if(previewBase?.key!==bk){const dist=previewBase&&previewBase.key.endsWith(`:${cityVersion}:${sim.budget}`)?previewBase.dist:roadDistance(city);previewBase={key:bk,dist,cur:effectiveCoverage(city,serviceKind,sim.budget,dist).cov};}
 const m=servicePreview(city,serviceKind,sim.budget,previewBase.dist,hover,previewBase.cur);
 const gain=new Float32Array(m.cov.length);for(const i of m.gain)gain[i]=1;
 coveragePreview={kind:serviceKind,cov:m.cov,gain};
 const touched=new Set<number>(),S=city.size;for(const i of m.changed)touched.add(((((i/S)|0)/CHUNK)|0)*chunkN+(((i%S)/CHUNK)|0));
 repaintInfoChunks(new Set([...previewChunks,...touched]));previewChunks=touched;
}
function clearServicePreview(){if(!coveragePreview&&!previewChunks.size)return;coveragePreview=null;previewKey='';repaintInfoChunks(previewChunks);previewChunks=new Set();}
function repaintInfoChunks(ids:Set<number>){for(const k of ids){const c=chunks[k];if(!c)continue;if(c.info.visible)paintInfo(c);else c.infoOf=null;}}
function paintHover(){overlay.clear();overlay.alpha=1;let tag:{text:string;bad:boolean}|null=null;
 if(!hover){showCostTag(null);if(tool==='service')clearServicePreview();return;}
 const tile=(x:number,y:number,c:number,a=.5)=>{const pts=[iso(x,y),iso(x+1,y),iso(x+1,y+1),iso(x,y+1)];overlay.poly(pts.flatMap(t=>[t.x,t.y])).fill({color:c,alpha:a}).stroke({color:INK,width:1,alpha:.35});};
 if(tool==='road'){const a=drag?drag.start:hover,b=drag?drag.end:hover,plan=roadPlan(a,b);tag=roadCostTag(city,sim.money,a,b);for(const p of plan.path)tile(p.x,p.y,plan.blocked||plan.cost>sim.money?0xdf9696:0x9e98d6,.55);showCostTag(tag);return;}
 const z=zoneFor(tool);
 if(z||tool==='erase'){
  if(tool==='erase'&&!drag&&picked){const b=picked;tag=eraseCostTag(city,hover,hover,b);for(let y=b.y;y<b.y+b.d;y++)for(let x=b.x;x<b.x+b.w;x++)tile(x,y,0xe5a6a2,.6);showCostTag(tag);return;}
  const a=drag?clampCell(drag.start):hover,b=drag?clampCell(drag.end):hover,r=rect(a,b);
  tag=z?zoneCostTag(city,a,b,z):eraseCostTag(city,a,b);
  for(let y=r.y0;y<=r.y1;y++)for(let x=r.x0;x<=r.x1;x++)tile(x,y,z?ZONE_COLOR[z]:0xe5a6a2,.45);showCostTag(tag);return;
 }
 // The coverage layer under a facility is itself green/red, so the footprint gets a light fill and a haloed outline to stand out.
 if(tool==='service'){const ok=serviceSpot(hover).ok,{x,y}=hover;tag=serviceCostTag(city,sim,serviceKind,hover);
  const pts=[iso(x,y),iso(x+2,y),iso(x+2,y+2),iso(x,y+2)].flatMap(t=>[t.x,t.y]);
  overlay.poly(pts).fill({color:ok?0xfff8ea:0xd9534f,alpha:ok?.6:.55}).stroke({color:0xffffff,width:6,alpha:.95,join:'round'});
  overlay.poly(pts).stroke({color:ok?0x2f7a62:0xb53a36,width:2.5,alpha:1,join:'round'});
  updateServicePreview();showCostTag(tag);return;}
 if(tool==='tree'){const ok=city.canPlace(hover.x,hover.y,1,1);tag=treeCostTag(city,sim.money,hover);tile(hover.x,hover.y,ok?0x82b5a1:0xdf9696,.55);showCostTag(tag);return;}
 showCostTag(null);
}
function selectTool(t:Tool){
 if(tool==='service'&&t!=='service'){clearServicePreview();setLayer(layerBeforeService);}
 if(t==='service'&&tool!=='service')layerBeforeService=layer;
 tool=t;document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>{const active=b.dataset.tool===t;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 $('#tool-name').textContent=TOOL_INFO[t].label;$('#tool-hint').textContent=TOOL_INFO[t].hint;$('#services').hidden=t!=='service';$('#densities').hidden=t!=='zoneR';
 if(t==='service')selectService(serviceKind);if(t==='zoneR')selectDensity(resZone);else if(t!=='select')hideBuildingCard();
 app.canvas.style.cursor=t==='select'?'grab':'crosshair';drag=null;paintHover();
}
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>b.onclick=()=>{sound.tool();selectTool(b.dataset.tool as Tool);});
document.querySelectorAll<HTMLElement>('.demand .bar').forEach(el=>{
 el.addEventListener('pointerenter',()=>showDemandTip(el));
 el.addEventListener('pointerleave',()=>hideDemandTip());
 // The bars only explain on hover; a click must not leave keyboard focus (and its ring) behind.
 el.addEventListener('pointerdown',e=>e.preventDefault());
 el.addEventListener('focus',()=>showDemandTip(el));
 el.addEventListener('blur',()=>hideDemandTip());
});
// After any change to the mirrored city: repaint dirty ground chunks and rebuild the draw list.
function mapChanged(){cityVersion++;markChanges();render();}
const changed=mapChanged;
let down:{x:number;y:number;cx:number;cy:number;pan:boolean;button:number}|null=null,space=false,spaceDragged=false,moved=false;
app.canvas.addEventListener('contextmenu',e=>e.preventDefault());
app.canvas.addEventListener('pointerdown',e=>{if(e.button>2)return;if(space)spaceDragged=true;const pan=space||e.button!==0||tool==='select';down={x:e.clientX,y:e.clientY,cx:camera.x,cy:camera.y,pan,button:e.button};moved=false;app.canvas.setPointerCapture(e.pointerId);
 if(!pan&&(tool==='road'||tool==='erase'||zoneFor(tool))){const c=cell(e.clientX,e.clientY);drag={start:c,end:c};paintHover();}});
function hideBuildingCard(){$('#building-card').hidden=true;selectedId=null;selectedLot=null;}
function showBuildingCard(b:Building){selectedId=b.id;selectedLot=null;const r=inspectBuilding(city,sim,analysis,b);$('#card-body').innerHTML=formatBuildingCard(r);const card=$('#building-card');card.hidden=false;placeBuildingCard();}
// The guide card shares the top-left corner; while it is open the building card sits right below it instead of on top.
function placeBuildingCard(){const card=$('#building-card'),g=$('#guide');if(card.hidden)return;if(g.hidden||innerWidth<=760){card.style.top='';card.style.maxHeight='';return;}
 const top=Math.round(g.getBoundingClientRect().bottom+12);card.style.top=`${top}px`;card.style.maxHeight=`${Math.max(160,innerHeight-top-140)}px`;}
// An empty zoned tile: why it is (not) growing (#28). False when the tile is not an empty zoned lot.
function showLotCard(x:number,y:number){const r=inspectLot(city,sim,analysis,x,y);if(!r)return false;selectedId=null;selectedLot={x,y};
 $('#card-body').innerHTML=`<div class="panel-title">${r.title}<small>${x}, ${y}</small></div><div class="eyebrow">${r.ok?'可以生长':'为什么不生长'}</div><ul class="reasons${r.ok?' ok':''}">${r.reasons.map(t=>`<li>${t}</li>`).join('')}</ul>`;
 $('#building-card').hidden=false;placeBuildingCard();return true;}
function refreshBuildingCard(){if(selectedLot){if(!showLotCard(selectedLot.x,selectedLot.y)){const b=city.buildings.get(city.cells[selectedLot.y*city.size+selectedLot.x]);if(b)showBuildingCard(b);else hideBuildingCard();}return;}if(selectedId==null)return;const b=city.buildings.get(selectedId);if(!b){hideBuildingCard();return;}showBuildingCard(b);}
$('#card-close').onclick=()=>hideBuildingCard();
app.canvas.addEventListener('pointermove',e=>{pointer={x:e.clientX,y:e.clientY};if(down){const dx=e.clientX-down.x,dy=e.clientY-down.y;if(Math.hypot(dx,dy)>5)moved=true;if(down.pan){camera.x=down.cx+dx;camera.y=down.cy+dy;render();}}
 hover=cell(e.clientX,e.clientY);if(drag)drag.end=hover;picked=tool==='erase'?hitBuilding(e.clientX,e.clientY):undefined;paintHover();});
app.canvas.addEventListener('pointerup',e=>{if(!down)return;const pan=down.pan,button=down.button;down=null;
 // Only a plain left click opens the building card; right / middle drags just pan.
 if(pan){if(tool==='select'&&!moved&&button===0&&!space){const b=hitBuilding(e.clientX,e.clientY);if(b)showBuildingCard(b);else{const c=cell(e.clientX,e.clientY);if(!(c.x>=0&&c.y>=0&&c.x<city.size&&c.y<city.size&&showLotCard(c.x,c.y)))hideBuildingCard();}}return;}
 const c=cell(e.clientX,e.clientY),d=drag;drag=null;
 if(tool==='road'&&d)act({t:'road',a:clampCell(d.start),b:clampCell(c)});
 else if(zoneFor(tool)&&d)act({t:'zone',a:d.start,b:c,z:zoneFor(tool)!});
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

// No separate pause button: clicking the running speed pauses, and that button shows ⏸ until it is clicked again to resume.
function setSpeed(s:number){speed=s;if(s)lastSpeed=s;post({type:'speed',speed:s});updateGuide();document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>{const n=Number(b.dataset.speed),on=n===s,paused=!s&&n===lastSpeed;b.classList.toggle('active',on);b.classList.toggle('paused',paused);b.setAttribute('aria-pressed',String(on));b.textContent=paused?'⏸':SPEED_GLYPH[n];b.setAttribute('aria-label',paused?`已暂停 · 点击或按空格以${SPEED_LABEL[n]}继续`:on?`${SPEED_LABEL[n]} · 再点或按空格暂停`:SPEED_LABEL[n]);b.title=b.getAttribute('aria-label')!;});}
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>b.onclick=()=>{const n=Number(b.dataset.speed);setSpeed(n===speed?0:n);});
function replaceCity(next:City,nextSim:SimState){city=next;sim=nextSim;analysis=null;focus=null;cursor.clear();blockers=[];blockersOf=null;selectedLot=null;coveragePreview=null;previewKey='';previewChunks=new Set();born.clear();selectedId=null;hideBuildingCard();lerp.fromPop=sim.pop;lerp.fromMoney=sim.money;vehicles.clear();ambience.reset();for(const s of sprites.values()){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();}sprites.clear();cache.clear();season=seasonOf(sim.day);
 loadWorker();setSpeed(speed);resetChunks();cityVersion++;refreshUnlocks();home();eventDeferred=null;eventAnnounced=null;if(eventDlg.open)eventDlg.close();syncSoftEvent(true);}
$('#stress').onclick=()=>{stress=!stress;const c=createDemo(stress);replaceCity(c,freshSim(c));$('#stress').textContent=stress?'返回示例街区':'载入密集测试城';status(stress?'已载入密集测试城：256×256，模拟照常在后台线程运行。':'已返回银杏街区示例。');};
function newCity(guided:boolean){const c=createEmpty(),s=freshSim(c);s.tutorial=guided?0:-1;replaceCity(c,s);selectTool(guided?'service':'road');if(guided)selectService('utility');status('一片新的土地。先在大道边建一座水电站，再拖出第一条街吧。');}
const confirmDlg=$<HTMLDialogElement>('#confirm-dialog');
let confirmResolve:((choice:string)=>void)|null=null;
// A modal with the given choices ([value, label, primary?]); Esc answers 'cancel'. The first choice gets focus.
function askChoice(title:string,body:string,choices:[string,string,boolean?][]){return new Promise<string>(resolve=>{confirmResolve=resolve;$('#confirm-title').textContent=title;$('#confirm-body').textContent=body;
 const box=$('#confirm-choices');box.replaceChildren(...choices.map(([v,label,primary])=>{const b=document.createElement('button');b.className=primary?'btn primary':'btn';b.textContent=label;b.dataset.choice=v;b.onclick=()=>{confirmDlg.close();confirmResolve?.(v);confirmResolve=null;};return b;}));
 confirmDlg.showModal();});}
confirmDlg.addEventListener('cancel',()=>{confirmResolve?.('cancel');confirmResolve=null;});
// Before replacing the city, back it up to the 应急档 (see backupThenConfirm in saving.ts).
const confirmReplace=(title:string,body:string)=>{closeDrawers();return backupThenConfirm(saves,askChoice,title,body);};
$('#new').onclick=async()=>{if(await confirmReplace('开始新城市？','当前进度会被替换。'))newCity(true);};
$('#guide-skip').onclick=()=>{edit({t:'tutorial',step:-1});updateGuide();status('已跳过引导。随时可以在顶栏「设置」里重新打开。');};
$('#guide-again').onclick=()=>{if(sim.tutorial>=0)return;edit({t:'tutorial',step:0});updateGuide();status('新手引导已打开，已完成的步骤会自动跳过。');};
$('#demo').onclick=async()=>{if(await confirmReplace('载入示例街区？','当前进度会被替换。')){const c=createDemo();replaceCity(c,freshSim(c));status('已返回银杏街区示例。');}};
$('#save').onclick=async()=>{reportSave(await saves.save('manual'));};
// Every load (slot, file) is migrated and checked first (savefile.ts); a damaged or too-new save is refused with its reason and
// the current city stays. Only a checked save reaches confirmReplace, so a bad file never costs the 应急档 its last backup.
async function replaceWithSave(g:SaveGame,title:string,body:string,done:string){if(!(await confirmReplace(title,body)))return;replaceCity(City.from(g.city,MAP_SIZE),g.sim);status(done);}
async function loadSlot(kind:SaveKind){const name=KIND_LABEL[kind];let g:SaveGame|undefined;
 try{g=await loadGame(SLOT_OF[kind]);}catch(e){return fail(`读取${name}失败：${saveErrorText(e)}。当前城市没有变化。`);}
 if(!g)return status(`还没有${name}。`);
 await replaceWithSave(g,`读取${name}？`,`${name}：${dateLabel(g.sim.day)} · 存于 ${clock(g.savedAt)}。当前进度会被替换。`,`已读取${name}：${dateLabel(g.sim.day)}。`);}
$('#export').onclick=async()=>{try{const d=await dumpWorker(),g=readSave(toStored(d.game)),name=saveFileName(g);
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([encodeSaveFile(g)],{type:'application/json'}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
 status(`已导出：${name}（${dateLabel(g.sim.day)}）。`);}catch(e){fail(`导出失败：${saveErrorText(e)}。`);}};
const importInput=$<HTMLInputElement>('#import-file');
$('#import').onclick=()=>{importInput.value='';importInput.click();};
importInput.onchange=async()=>{const file=importInput.files?.[0];if(!file)return;let g:SaveGame;
 try{if(file.size>64e6)throw new SaveContentError('corrupt','文件过大');g=decodeSaveFile(await file.text());}catch(e){return fail(`导入失败：${saveErrorText(e)}。当前城市没有变化。`);}
 await replaceWithSave(g,'导入存档？',`${file.name}：${dateLabel(g.sim.day)}。当前进度会被替换。`,`已导入：${dateLabel(g.sim.day)}。`);};
// The slot list, read back from storage (so it also shows saves from earlier sessions); each row has its own 读取 button.
const SLOT_KINDS:SaveKind[]=['manual','auto','safety'];
async function refreshSaveInfo(){const reads=await Promise.all(SLOT_KINDS.map(k=>loadGame(SLOT_OF[k]).then(g=>g as SlotRead,error=>({error}))));
 $('#slots').replaceChildren(...slotRows(SLOT_KINDS.map((k,i)=>[k,reads[i]]),dateLabel).map(r=>{const li=document.createElement('li');li.className='slot';li.dataset.slot=r.kind;
  const t=document.createElement('span');t.textContent=r.text+(r.newest?' · 最新':'');const b=document.createElement('button');b.className='btn-text';b.textContent='读取';b.disabled=!r.loadable;b.dataset.loadSlot=r.kind;b.setAttribute('aria-label',`读取${KIND_LABEL[r.kind]}`);b.onclick=()=>loadSlot(r.kind);
  li.append(t,b);return li;}));}
// Top-bar drawers: finance / settings. One open at a time.
const DRAWER_BTNS:Record<string,string>={finance:'hud-money',settings:'btn-settings'};
function closeDrawers(){for(const id of Object.keys(DRAWER_BTNS)){const d=$(`#drawer-${id}`);d.hidden=true;const b=$(`#${DRAWER_BTNS[id]}`);b.setAttribute('aria-pressed','false');}}
function openDrawer(id:string){const d=$(`#drawer-${id}`),was= !d.hidden;closeDrawers();if(was)return;d.hidden=false;$(`#${DRAWER_BTNS[id]}`).setAttribute('aria-pressed','true');}
document.querySelectorAll<HTMLButtonElement>('.info-btn').forEach(b=>{const [kind,arg]=(b.dataset.info??'').split(':');if(!kind)return b.classList.add('static');b.onclick=()=>{sound.click();clearServicePreview();setLayer(layer===arg?'none':arg as Layer,true);};});
$('#hud-money').onclick=()=>{sound.click();openDrawer('finance');};
$('#btn-settings').onclick=()=>{sound.click();openDrawer('settings');refreshSaveInfo();};
document.querySelectorAll('[data-close-drawer]').forEach(b=>(b as HTMLButtonElement).onclick=()=>closeDrawers());
document.addEventListener('pointerdown',e=>{const t=e.target as Node;if(!(t instanceof Element))return;if(t.closest('.drawer')||t.closest('[aria-controls^="drawer-"]')||t.closest('dialog'))return;closeDrawers();});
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

// Soft city events (#31; #43 review). The pending event lives in sim.pendingEvent (saved with the city) and blocks new ones until
// answered. An event that arrives during play never opens a modal by itself (it would swallow clicks and shortcuts mid-drag): it
// is announced once in the status line and waits as 「✉ 城市小事待处理」 in the alerts bar until clicked. Loading or importing a
// city whose save has one pending opens it at once — the player just asked for that city. Esc (dialog cancel) means "later".
let eventAnnounced:string|null=null;
function showSoftEvent(id:string){
 const ev=softById(id);if(!ev||eventDlg.open)return;
 $('#event-title').textContent=ev.title;$('#event-body').textContent=ev.body;
 const box=$('#event-choices');box.innerHTML=ev.choices.map(c=>`<button type="button" class="btn" data-choice="${c.id}">${c.label}</button>`).join('');
 box.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach(b=>b.onclick=()=>{eventDeferred=null;eventDlg.close();const r=edit({t:'event',choice:b.dataset.choice!});if(r.msg)status(r.msg);playSound(r);updateAlerts();});
 eventDlg.showModal();updateAlerts();
}
// open: called for a freshly loaded city (show its pending event); otherwise (snapshots, other dialogs closing) only announce.
function syncSoftEvent(open=false){
 const id=sim.pendingEvent;
 if(!id||!softById(id)){if(eventDlg.open)eventDlg.close();eventDeferred=null;eventAnnounced=null;return;}
 if(eventDlg.open||dialog.open||welcome.open||confirmDlg.open)return;
 if(open&&id!==eventDeferred){eventAnnounced=id;showSoftEvent(id);return;}
 if(id!==eventAnnounced){eventAnnounced=id;status(`城市小事「${softById(id)!.title}」：点右上角提醒栏「✉ 城市小事待处理」来处理。`);updateAlerts();}
}
function reopenSoftEvent(){eventDeferred=null;if(sim.pendingEvent)showSoftEvent(sim.pendingEvent);}

const nameInput=$('#city-name') as HTMLInputElement;
nameInput.addEventListener('change',()=>{const n=normalizeCityName(nameInput.value);nameInput.value=n===DEFAULT_CITY_NAME?'':n;if(n!==sim.cityName){const r=edit({t:'rename',name:n});if(r.msg)status(r.msg);}});
nameInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();nameInput.blur();}});

async function exportShot(){
 const wasHidden=document.body.classList.contains('ui-hidden');
 if(!wasHidden)toggleUI();
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 try{
  // Read the frame through Pixi (it renders into its own target), not the WebGL canvas: without preserveDrawingBuffer the
  // canvas may already be cleared by the time this runs (PR #43 review).
  const url=await app.renderer.extract.base64({target:app.stage,frame:app.screen,format:'png'});
  const a=document.createElement('a');
  const stamp=dateLabel(sim.day).replace(/\s+/g,'');
  a.download=`${sim.cityName.replace(/[\\/:*?"<>|]/g,'_')}-${stamp}.png`;a.href=url;a.click();
  status(`已导出「${sim.cityName}」画面。`);
 }catch{fail('截图失败：浏览器限制了画布导出。');}
 finally{if(!wasHidden)toggleUI();}
}
$('#shot').onclick=()=>{sound.click();exportShot();};
// Audio can only start after a user gesture.
window.addEventListener('pointerdown',()=>sound.start(),{capture:true});
function toggleSound(){sound.start();sound.setMuted(!sound.muted);const b=$('#sound');b.classList.toggle('muted',sound.muted);b.setAttribute('aria-pressed',String(!sound.muted));status(sound.muted?'已静音。':'声音已打开。');}
// Hide every HUD panel so the whole city shows; the toggle itself stays in the top-right corner.
function toggleUI(){const hide=!document.body.classList.contains('ui-hidden');if(hide){closeDrawers();hideBuildingCard();}document.body.classList.toggle('ui-hidden',hide);const b=$('#hide-ui');b.innerHTML=hide?ICON.eyeOff:ICON.eye;b.setAttribute('aria-pressed',String(hide));const t=hide?'显示界面 · H':'隐藏界面 · H';b.title=t;b.setAttribute('aria-label',t);}
$('#hide-ui').onclick=toggleUI;
$('#sound').onclick=toggleSound;$('#sound').classList.toggle('muted',sound.muted);$('#sound').setAttribute('aria-pressed',String(!sound.muted));
function setAlwaysDay(on:boolean){ambience.alwaysDay=on;localStorage.setItem('dreamcity.alwaysDay',on?'1':'0');const b=$('#daynight');b.textContent=on?'☀ 一直白天':'☾ 昼夜交替';b.setAttribute('aria-pressed',String(!on));}
$('#daynight').onclick=()=>setAlwaysDay(!ambience.alwaysDay);setAlwaysDay(localStorage.getItem('dreamcity.alwaysDay')==='1');
const dialogOpen=()=>dialog.open||welcome.open||confirmDlg.open||eventDlg.open;
eventDlg.addEventListener('cancel',()=>{eventDeferred=sim.pendingEvent;status('这件城市小事先放一放：点提醒栏「✉ 城市小事待处理」随时回来处理（处理前不会有新的小事）。');queueMicrotask(updateAlerts);});
// An event that arrived behind another dialog is announced once that one closes.
for(const d of [welcome,dialog,confirmDlg])d.addEventListener('close',()=>syncSoftEvent());
syncSoftEvent(true);
window.addEventListener('keydown',e=>{if(isModifier(e)){panKeys.clear();space=false;}if(dialogOpen())return;
 // Typing in the city name (or any field) keeps every key: H, P, G, M, digits, space, WASD, Ctrl+Z all edit the text. Esc leaves the field.
 if(isTypingTarget(e.target as HTMLElement|null)){if(e.key==='Escape')(e.target as HTMLElement).blur();return;}
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undoLast();return;}if(e.key==='F3'){e.preventDefault();setDebug(!debugMode,true);return;}if(e.key==='Escape'){if(!$('#building-card').hidden){hideBuildingCard();return;}if(Array.from(document.querySelectorAll('.drawer')).some(d=>!(d as HTMLElement).hidden)){closeDrawers();return;}selectTool('select');return;}if(e.ctrlKey||e.metaKey||e.altKey)return;if(!(e.target instanceof HTMLInputElement)&&panKeys.down(e))e.preventDefault();if(e.key.toLowerCase()==='m')toggleSound();if(e.key.toLowerCase()==='h'&&!e.repeat)toggleUI();if(e.code==='Space'){if(!e.repeat){space=true;spaceDragged=false;}e.preventDefault();}const k=e.key.toLowerCase();if(k==='g')toggleGrid();if(k==='p')setSpeed(speed?0:lastSpeed);const n=Number(e.key);if(n>=1&&n<=TOOLS.length)selectTool(TOOLS[n-1]);});
// HUD buttons clicked with the mouse give up focus, so a later shortcut key (Space, P, 1–8) doesn't light up the keyboard focus ring on them.
document.addEventListener('click',e=>{const b=(e.target as HTMLElement).closest?.('.topbar button,.info-rail button,.dock button');if(b instanceof HTMLElement&&e.detail>0)b.blur();});
// A tap of Space toggles pause; holding it while pressing the mouse pans instead.
window.addEventListener('keyup',e=>{if(isTypingTarget(e.target as HTMLElement|null)){space=false;panKeys.up(e);return;}if(isModifier(e))space=false;if(e.code==='Space'){if(space&&!spaceDragged&&!dialogOpen()){e.preventDefault();setSpeed(speed?0:lastSpeed);}space=false;}panKeys.up(e);});window.addEventListener('blur',()=>{space=false;panKeys.clear();down=null;drag=null;});
// A hidden tab gets no keyup either (and blur does not always fire first).
document.addEventListener('visibilitychange',()=>{if(document.hidden){space=false;panKeys.clear();}});
let lastWidth=innerWidth,lastHeight=innerHeight;window.addEventListener('resize',()=>{camera.x+=(innerWidth-lastWidth)/2;camera.y+=(innerHeight-lastHeight)/2;lastWidth=innerWidth;lastHeight=innerHeight;render();});
// The simulation clock lives in the worker; each frame only animates, interpolates and reports.
let frames:number[]=[];app.ticker.add(t=>{
 frames.push(t.elapsedMS);if(frames.length>300)frames.shift();
 if(frames.length%30===0){const avg=frames.reduce((a,b)=>a+b,0)/frames.length;$('#perf').textContent=`${Math.round(1000/avg)} FPS · ${ordered.length} 可见物件 · ${cache.size} 缓存纹理 · ${city.size}² 地图 · 模拟 ${workerStepMs.toFixed(0)} ms/天（后台线程）`;}
 const dt=Math.min(t.elapsedMS,100)/1000;
 panFromKeys(dt);
 vehicles.update(city,speed?analysis?.traffic??null:null,dt,[0,1,1.5,2][speed]);
 placeWalkers();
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

// Arrow keys / WASD pan (screen space). Held keys applied each frame.
// Held-key rules (incl. dropping keys whose keyup the browser swallows) live in keys.ts.
const panKeys=new PanKeys();
function panFromKeys(dt:number){
 if(!panKeys.size) return;
 // A dialog opened while a key was held: its keyup may go to the dialog, so stop panning now rather than drift behind it.
 if(dialogOpen()){panKeys.clear();space=false;return;}
 const {dx,dy}=panKeys.direction();
 if(!dx&&!dy) return;
 const sp=420*dt;
 camera.x+=dx*sp; camera.y+=dy*sp; render();
}

Object.defineProperty(window,'dreamcity',{get:()=>({buildings:city.buildings.size,visible:ordered.length,textures:cache.size,camera:{...camera},frames:[...frames],mapSize:city.size,stress,tool,cars:vehicles.count,pathStats:vehicles.pathStats,sim:{...sim},
 counts:counts(city),chunks:{total:chunks.length,visible:chunks.filter(c=>c.lod.some(v=>v.g.visible)).length,pending:groundPending,builds:chunkBuilds,lastMs:chunkMs},worker:{stepMs:workerStepMs,applyMs,snapshots,sentSeq:ledger.sentSeq,inFlight:ledger.inFlight},
 season,time:ambience.time,night,tint,weather:ambience.weather,weatherMix:{...ambience.mix},muted:sound.muted,lit:[...sprites.values()].filter(s=>s.lit).length,
 panKeys:panKeys.size,
 // Test hooks for acceptance checks: jump the visual clock or force a season repaint.
 setTime:(t:number)=>{ambience.clock=Math.floor(ambience.clock/DAY_SECONDS)*DAY_SECONDS+t*DAY_SECONDS;},setDay:(d:number)=>{edit({t:'day',day:d});season=seasonOf(d);changed();},setWeather:(w:Weather|null)=>{ambience.forced=w;},undo:undoLast,undoDepth:()=>ledger.depth,
 // Centre the camera on a tile at a zoom (benchmarks).
 queueEvent:(id:string)=>edit({t:'queueEvent',id}),
 look:(x:number,y:number,zoom:number)=>{const p=iso(x,y);camera={x:innerWidth/2-p.x*zoom,y:innerHeight/2-p.y*zoom,zoom};render();},
 // Browser regression tests (#11): where a tile's centre is on screen, what is on a tile, and which buildings exist — read-only, the tests still act through the real UI.
 screenOf:(x:number,y:number)=>{const p=iso(x+.5,y+.5);return {x:camera.x+p.x*camera.zoom,y:camera.y+p.y*camera.zoom};},
 tile:(x:number,y:number)=>({road:city.road(x,y),zone:city.zones[y*city.size+x],building:city.cells[y*city.size+x]}),
 list:()=>[...city.buildings.values()].map(({id,x,y,w,d,kind})=>({id,x,y,w,d,kind}))})});
loadWorker();resetChunks();setSpeed(1);refreshUnlocks();home();selectTool('select');setLayer('none');
if(!localStorage.getItem('dreamcity.welcomed'))welcome.showModal();
