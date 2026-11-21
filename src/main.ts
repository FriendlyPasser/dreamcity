import { Application, Container, Graphics, Rectangle, Sprite, Text, type Texture } from 'pixi.js';
import { createNew, canExpand, expandPrice, expandLeft, blockInfo, openCount } from './terrain';
import { BLOCK, PRESET_LABEL, type Preset, City, createDemo, iso, uniso, zoomAt, seeded, roadShape, drawOrder, depthKey, SERVICE_KINDS, CHUNK, MAP_SIZE, ZONE_OF, housesPeople, yuan, type Building, type Point, type Zone, type ServiceKind } from './core';
import { ArtCache, artKey, isSeamlessPlot, plotMaskOf, heightOf, INK, mix } from './art';
import { newState, openDemo, census, computeDemand, dateLabel, effectiveCoverage, roadDistance, serviceBudget, type SimState, type Analysis } from './sim';
import { applyEdit, clampCell as clampTo, rect, roadPlan as planRoad, serviceSpot as spotFor, facilityInfo, UNDOABLE, type Edit, type EditResult, type Facility } from './edits';
import { isLandmark, LANDMARKS, landmarkIn } from './landmarks';
import { serviceOf, isLarge, largeOf, LARGE_KINDS } from './large';
import { libraryLayer, CLEAN_KINDS, CULTURE_KINDS, isClean, isCulture } from './neighborhood';
import { isPassenger } from './tourism';
import { isFreight, FREIGHT_KINDS } from './freight';
import type { AckOutcome, EditAck, UndoEntry } from './confirm';
import { clearCutsOutside, stopCostTag, tramStopCostTag, roadCostTag, zoneCostTag, eraseCostTag, serviceCostTag, treeCostTag, inspectBuilding, formatBuildingCard, servicePreview, facilityHint, freightHint, passengerHint, collectProblems, summarizeProblems, explainDemand, jobsTip, type Problem } from './inspect';
import { streetsOf, streetAt, NAME_ZOOM } from './names';
import { wireIndustry, openIndustry, paintIndustry, industryDialog, type IndustryInput } from './industryui';
import { wireServices, openServices, paintServices, serviceDialog } from './serviceui';
import { wirePeople, openPeople, paintPeople, peopleDialog } from './peopleui';
import { cashForecast } from './ledger';
import { wireLedger, openLedger, paintLedger, ledgerDialog, focusTreasury } from './ledgerui';
import { creditLimit, LOAN_TIERS } from './loans';
import { FESTIVAL_FUND, FUNDING_KEYS, fundingExpenseLabel, fundingOf, type Funding, type FundingKey } from './funding';
import { industryRows, tradeByChain } from './industry';
import { wireWishes, paintWishes, closeWishes } from './wishui';
import { wirePhoto, enterPhoto, photoOn, photoState } from './photoui';
import { wireAlbum, openAlbum, albumDialog, albumState } from './albumui';
import { Celebration, wholeCity, type Size as CelebSize } from './celebrate';
import { Growth, settle, LAND_AT, SETTLE_END } from './growth';
import { ALBUM_FRAME, ALBUM_ZOOM, THUMB, PHOTO_MAX_BYTES, dataBytes, type AlbumPhoto } from './album';
import { describeWish, rewardText, type Wish } from './wishes';
import type { Snapshot } from './simhost';
import { SimLink } from './simlink';
import { store as saveStore, saveErrorText, type CityMeta } from './save';
import { readSave, loadCity, toStored, encodeSaveFile, decodeSaveFile, saveFileName, SaveContentError, type SaveGame } from './savefile';
import { persistOnce, PERSIST_NOTE, type PersistState } from './persist';
import { SaveManager, saveBeforeSwitch, migrateLegacy, saveText, cityLine, type Dump, type SaveReport } from './saving';
import { inspectLot, cycle, centerOn, type Spot } from './blockers';
import { formatTrends } from './trends';
import { Vehicles } from './vehicles';
import { Pedestrians, drawLifeWalker, type LifeWalker } from './pedestrians';
import { loadOf } from './traffic';
import { ROAD_LEVELS, type RoadLevel } from './roads';
import { seasonOf, clockLabel, DAY_SECONDS, SEASON_LABEL, WEATHER_LABEL, type Season, type Weather } from './seasons';
import { Ambience } from './ambience';
import { Festive } from './festive';
import { FESTIVALS, FESTIVAL_DAYS, festivalChip, festivalOn, festivalSummary, liveliness, nextFestival } from './festivals';
import { PanKeys, isModifier, isTypingTarget } from './keys';
import { Sound } from './audio';
import { MILESTONES, TUTORIAL, UNLOCK_LABEL, counts, canUse, levelFor, unlockLevel, type Milestone } from './progress';
import { dueHints, type Hint } from './hints';
import { normalizeCityName, DEFAULT_CITY_NAME } from './goals';
import { softById } from './events';
import './style.css';
import { TOOLS, TOOL_INFO, SPEED_GLYPH, SPEED_LABEL, DENSITIES, INDUSTRIES, GREENS, ZONE_COLOR, LAYERS, ICON, BAD_HIGH, zoneFor as zoneForTool, type Tool, type Layer } from './tools';
import { wealthTierOf } from './wealth';
import { mountShell } from './shell';
import { createChallenge, startChallenge, challengeById, expandRule } from './challenges';
import { wireWelcome, pickedMode, pickedChallenge, paintLocks, paintChallengeNote } from './challengeui';
import { toggleStop, draftLine, draftPlan, draftText, lineListHtml, routeColors, laneCostTag, trackCostTag, type Draft, type TransitMode } from './transitui';
import { lanePlan, trackPlan, LANE_LEVEL, isTrackRoad } from './transit';
import type { LinePlan } from './transit';
let resZone:Zone=1,indZone:Zone=3,roadLevel:RoadLevel=1;
// The 树木 tool's option (#78): -1 a street tree, else a DECORS index.
let green=-1;
// 公交 tool (#57): building stops or drawing a line; the line being drawn and its plan on today's map.
const TRAM_MODES:TransitMode[]=['tramstop','track'];
let transitMode:TransitMode='stop',draft:Draft|null=null,draftP:LinePlan|null=null,layerBeforeTransit:Layer='none',routeOf:{a:Analysis|null;c:Int32Array}|null=null;
const zoneFor=(t:Tool)=>zoneForTool(t,resZone,indZone);
// The HTML shell (top bar, drawers, dock, dialogs) is built in shell.ts; everything below wires behaviour onto its ids.
mountShell();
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
const E2E=new URLSearchParams(location.search).has('e2e');
const app=new Application();await app.init({resizeTo:window,backgroundAlpha:0,antialias:!E2E,resolution:E2E?1:Math.min(devicePixelRatio,2),autoDensity:true});
$('#scene').appendChild(app.canvas);
// Cars sit between ground and buildings: buildings never stand on roads, so only shadows (correctly) fall over them.
// Lamp light pools sit on the ground untinted, so they glow when the scene darkens; fx (birds, leaves, cloud shadows) floats above the city; sky (rain, snow) is in screen space.
// Ground, lamp pools and info layers are cached per 32×32 chunk (see paintGround); `ground`/`lamps` point at the chunk being painted.
const world=new Container(),groundLayer=new Container(),lampLayer=new Container(),infoLayer=new Container(),cars=new Graphics(),trainLayer=new Graphics(),objects=new Container(),streetLayer=new Container(),fx=new Graphics(),overlay=new Graphics(),markers=new Graphics(),sky=new Graphics();world.addChild(groundLayer,lampLayer,infoLayer,cars,streetLayer,objects,trainLayer,fx,overlay,markers);
let ground=new Graphics(),lamps=new Graphics();
const vehicles=new Vehicles(cars,trainLayer),ambience=new Ambience(fx,sky,E2E?8:.25);app.stage.addChild(world,sky);
const pedestrians=new Pedestrians();
// Festivals and event traces (#82): stalls and people on the ground under the buildings, lanterns and bunting over them, their
// night glow untinted (like lamp pools), fireworks in screen space under the rain.
const festive=new Festive(app.renderer,E2E?{resolution:1,antialias:false}:undefined);world.addChildAt(festive.ground,world.getChildIndex(objects));world.addChildAt(festive.air,world.getChildIndex(objects)+1);world.addChildAt(festive.glow,world.getChildIndex(festive.air)+1);app.stage.addChildAt(festive.sky,app.stage.getChildIndex(sky));
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
// Celebrations (#83, celebrate.ts): fireworks and confetti in screen space over everything, under the HUD.
const celebLayer=new Graphics(),celeb=new Celebration(celebLayer);app.stage.addChild(celebLayer);let glow=0;
// Growth touches (#83 part 5, growth.ts): dust and sign flashes in world space just above the buildings. Off with reduced motion.
const growthLayer=new Graphics(),growth=new Growth(growthLayer);world.addChildAt(growthLayer,world.getChildIndex(objects)+1);
const landed=new Set<number>();
reducedMotion.addEventListener('change',()=>{if(reducedMotion.matches){growth.clear();born.clear();landed.clear();updateObjects();}});
const cache=new ArtCache(app,E2E?{resolution:1,antialias:false}:undefined);
const facadeOf=()=>sim.facade===1;
// expandView: the map-expansion view (#58) is open over the 浏览 tool.
let expandView=false;
let city=openDemo(),sim:SimState=freshSim(city),tool:Tool='select',grid=false,hover:Point|null=null,speed=1,lastSpeed=1,stress=false;
let serviceKind:Facility='utility',layer:Layer='none',analysis:Analysis|null=null,layerBeforeService:Layer='none';
let coveragePreview:{kind:ServiceKind|'highschool'|'library';cov:Float32Array;gain:Float32Array}|null=null,previewKey='',previewChunks=new Set<number>(),selectedId:number|null=null,selectedStreet:{at:number,axis:'x'|'y'}|null=null;
let pointer:{x:number;y:number}={x:0,y:0};

let camera={x:innerWidth*.5,y:innerHeight*.52-city.size*16,zoom:1};
// by/h: the sprite's resting y and texture height, for the grow-in animation.
type Shown={sprite:Sprite;flag:Sprite|null;flags:Texture[]|null;lit:Sprite|null;key:string;bx:number;by:number;h:number};
const sprites=new Map<number,Shown>();let ordered:Building[]=[];
let season:Season=seasonOf(0),tint=0xffffff,night=0;
function freshSim(c:City){const s=newState(7),k=census(c);s.demand=computeDemand(k,s.taxes,s.happiness);s.pop=k.pop;s.jobs=k.cJobs+k.iJobs;s.milestone=levelFor(s.pop);return s;}
// --- Simulation worker --------------------------------------------------------
// The worker owns the authoritative city and steps it on a fixed tick. Edits apply here at once (prediction) and are sent along;
// the worker answers each with its own result (EditAck, see confirm.ts), which decides the status line and the undo history.
// Snapshots older than the last edit we sent are stale, so only their events (sounds, milestones) are used; snapshots and acks
// from before the latest load belong to the previous city and are dropped.
const worker=new Worker(new URL('./sim.worker.ts',import.meta.url),{type:'module'});
const link=new SimLink(worker,{ack:a=>onAck(a),snapshot:(s,use,list)=>onSnapshot(s,use,list)}),ledger=link.ledger;
if(E2E)link.setDayMs([Infinity,500,80,20]);
function edit(e:Edit,undoing?:UndoEntry):EditResult{const r=applyEdit(city,sim,e);link.send(e,r,undoing);if(cityId)saves.saveSoon();return r;}
function loadWorker(){link.load(city,sim);}
// Saves take the worker's authoritative state (every edit sent before the request applied or refused), not the mirror.
// cityId: the city being played, its id in 我的城市; null before one is chosen (first visit) and for the stress-test city.
let cityId:string|null=null;
function dumpWorker():Promise<Dump>{const gen=ledger.loadSeq,cid=cityId;return link.dump().then(d=>({gen,city:cid,game:{city:d.city,sim:d.sim,savedAt:Date.now()}}));}
// After the first save that committed, ask the browser to keep our storage (persist.ts); a refusal only shows in 我的城市.
const persist=persistOnce();let persistState:PersistState|null=null;
const askKeep=()=>void persist().then(p=>{persistState=p;renderPersist();});
const reportSave=(r:SaveReport)=>{if(r.ok)askKeep();const t=saveText(r,dateLabel);if(t)(r.ok?status:fail)(t);};
const saves=new SaveManager(saveStore,dumpWorker,()=>ledger.loadSeq,reportSave);
// Render-side interpolation between fixed ticks: HUD numbers ease from the previous day's values, new buildings grow in.
const lerp={pop:0,money:0,fromPop:0,fromMoney:0,at:0,ms:500};
const born=new Map<number,number>();
let workerStepMs=0,snapshots=0,applyMs=0;
// Snapshots older than the last edit we sent are stale: only their events (sounds, milestones, the auto-save) count.
function onSnapshot(s:Snapshot,use:'stale'|'current',list:Building[]|null){
 const ev=s.events;snapshots++;
 if(ev.grown)sound.grow();
 for(const m of ev.milestones)celebrate(m);
 for(const g of ev.goals){status(`目标「${g.name}」达成：${g.line}${s.sim.free?'':`（+¥${g.reward.toLocaleString('zh-CN')}）`}`);sound.milestone();party('small');if(g.facade){for(const s of sprites.values()){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();}sprites.clear();changed();}}
 if(ev.monthEnd&&s.sim.lastIncome>s.sim.lastUpkeep)sound.coin();
 if(ev.monthEnd)paintChallengeNote(city,s.sim);
 // A wish that came true (#82): its reward, said once, with the resident’s thanks said on the spot.
 // Festivals (#82): a notice a week ahead, a word when one starts, and the summary when it ends.
 if(ev.festival){status(festivalSummary(ev.festival));sound.milestone();}else if(ev.days)festNotice(s.sim.day);
 for(const w of ev.wishes){status(`心愿实现了：${describeWish(city,s.sim,w).title}。酬谢 ${rewardText(w.kind,s.sim.free)}。「${w.thanks}」`);sound.coin();}
 // A month end in any snapshot of this city makes an auto-save due, even when the snapshot itself is stale (see saving.ts).
 if(ev.monthEnd)saves.autoSave();
 // A challenge met (#84): said once and last (a wish or festival line in the same days would hide it), with the stamp in the city list.
 if(ev.challenge){const ch=challengeById(ev.challenge);if(ch){status(`挑战「${ch.name}」完成了，用了 ${s.sim.chMonths} 个月。城市列表里盖上了章。`);sound.milestone();party('small');}}
 if(use==='stale'||!list)return;
 workerStepMs=s.stepMs;
 const now=performance.now();
 // New buildings rise and settle (growth.ts); with reduced motion they appear at full height at once.
 if(ev.days){if(!reducedMotion.matches)for(const b of list)if(!city.buildings.has(b.id))born.set(b.id,now);
  lerp.fromPop=shownPop();lerp.fromMoney=shownMoney();lerp.at=now;lerp.ms=Math.min(Math.max(s.dayMs,250),1000);}
 else{lerp.fromPop=s.sim.pop;lerp.fromMoney=s.sim.money;}
 const level=sim.milestone;
 city.setBuildings(list,s.nextId);city.roads.set(s.roads);city.zones.set(s.zones);city.open.set(s.open);sim=s.sim;
 if(sim.milestone!==level)refreshUnlocks();
 if(s.analysis)analysis=s.analysis;
 if(ev.days){const f=s.sim.food;if(f.need>0&&f.sold<f.need*.9)foodLowDays+=ev.days;else foodLowDays=0;}
 if(!photoOn()&&seasonOf(sim.day)!==season){season=seasonOf(sim.day);if(ev.days)status(`${SEASON_LABEL[season]}天到了。`);}
 mapChanged();refreshBuildingCard();simChanged();syncSoftEvent();updateGuide();updateAlerts();paintWishes(city,sim);applyMs=performance.now()-now;
}
const ease=(t:number)=>t>=1?1:1-(1-t)**3;
const lerpT=()=>ease(Math.min(1,(performance.now()-lerp.at)/lerp.ms));
const shownPop=()=>Math.round(lerp.fromPop+(sim.pop-lerp.fromPop)*lerpT());
const shownMoney=()=>lerp.fromMoney+(sim.money-lerp.fromMoney)*lerpT();
// Notices sit under the top-right buttons, above the alerts, and fade out 5 s after the latest one; once faded they collapse.
let toastTimer=0;
const hideToast=(t:HTMLElement)=>{t.classList.remove('show');toastTimer=window.setTimeout(()=>{t.hidden=true;},600);};
const status=(s:string)=>{const t=$('#toast');clearTimeout(toastTimer);t.textContent=s;if(!s){hideToast(t);return;}t.hidden=false;void t.offsetWidth;t.classList.add('show');toastTimer=window.setTimeout(()=>hideToast(t),5000);};
const fail=(s:string)=>{status(s);sound.error();};
// Population and money ease between simulation ticks; written every frame, touched only when the text changes.
let hudText='';
function hudFrame(){const p=shownPop(),m=shownMoney(),t=`${p}|${Math.round(m)}|${sim.free}`;if(t===hudText)return;hudText=t;
 $('#pop').textContent=p.toLocaleString('zh-CN');$('#money').textContent=sim.free?'不限':yuan(m);$('#money').classList.toggle('negative',!sim.free&&m<0);}
const kilo=(v:number)=>v>=1000?`${(v/1000).toFixed(v>=10000?0:1)}k`:String(v);
// The industry panel's input (#103 step 5): today's balance per network when the worker has sent one, else the saved totals.
const industryInput=():IndustryInput=>({food:{bal:analysis?.food,stats:sim.food},daily:{bal:analysis?.daily,stats:sim.daily},appl:{bal:analysis?.appl,stats:sim.appl}});
// Finance drawer, below the city's own books (#103 step 5): last month's wages and the tax on them, and trade by commodity.
// Shops and workshops pay for imports and keep export income themselves, so these rows are a record, not city money.
function ledgerMore(){
 const L=sim.ledger,rows=tradeByChain(industryInput()),u=(v:number)=>Math.round(v).toLocaleString('zh-CN');
 const wage=sim.day>=30&&L.wages?`<em class="ledger-h">居民的钱 · 上月</em><span>工资总额</span><b>${yuan(L.wages)}</b><span>其中按收入交的税</span><b>${yuan(L.taxR)}</b>`:'';
 const trade=rows.some(r=>r.unitsIn+r.unitsOut>=.5)?`<em class="ledger-h">进出口 · 今天（店铺和工坊自己付）</em>${rows.map(r=>`<span>${r.name} · 进 ${u(r.unitsIn)} / 出 ${u(r.unitsOut)}</span><b>−${yuan(Math.round(r.imports))} / +${yuan(Math.round(r.exports))}</b>`).join('')}${sim.day>=30&&L.wages?`<span>上月合计</span><b>−${yuan(L.imports)} / +${yuan(L.exports)}</b>`:''}`:'<em class="ledger-h">进出口</em><span>今天没有进出口</span><b>—</b>';
 return wage+trade;
}
function updateHud(){
 $('#mood').textContent=sim.pop?`${Math.round(sim.happiness*100)}%`:'—';
 $('#commute').textContent=sim.commute?`${Math.round(sim.commute)}分`:'—';
 for(const k of ['r','c','i'] as const){$<HTMLInputElement>(`[data-tax="${k}"]`).value=String(sim.taxes[k]);$(`#tax-${k}`).textContent=`${sim.taxes[k]}%`;}
 const maxBudgetPct=!sim.free&&sim.austerity.active?100:150;
 for(const k of SERVICE_KINDS){const v=Math.min(Math.round(serviceBudget(sim,k)*100),maxBudgetPct);const inp=$<HTMLInputElement>(`[data-budget="${k}"]`);inp.max=String(maxBudgetPct);inp.value=String(v);$(`#budget-${k}`).textContent=`${v}%`;}
 $('#tourists').textContent=`游客 ${sim.tourists ?? 0}/天`;
 const funding=fundingOf(sim);
 for(const k of FUNDING_KEYS){const sel=$<HTMLSelectElement>(`[data-funding="${k}"]`);sel.value=funding[k];sel.disabled=sim.austerity.active;}
 $('#funding-status').hidden=!sim.austerity.active;
 const touristIncome=sim.day>=30?(sim.history.at(-1)?.detail?.touristTax??0):(sim.touristTax??0);
 const L=sim.ledger;$('#ledger').innerHTML=(sim.day<30?'<em class="ledger-h">第一个月结束后显示账目</em>':`${L.wages?`<span>住宅税（按收入）</span><b>+${yuan(L.taxR)}</b><span>商业和工业税</span><b>+${yuan(L.tax-L.taxR-touristIncome)}</b>`:`<span>税收</span><b>+${yuan(L.tax-touristIncome)}</b>`}<span>道路维护</span><b>−${yuan(L.roads)}</b><span>公共设施</span><b>−${yuan(L.services)}</b><span>绿化养护</span><b>−${yuan(L.trees)}</b>${!L.wages&&L.exports?`<span>食品出口</span><b>+${yuan(L.exports)}</b>`:''}${!L.wages&&L.imports?`<span>食品进口</span><b>−${yuan(L.imports)}</b>`:''}${L.fares?`<span>公交车费</span><b>+${yuan(L.fares)}</b>`:''}${L.transit?`<span>公交运营</span><b>−${yuan(L.transit)}</b>`:''}${L.loanInterest?`<span>贷款利息</span><b>−${yuan(L.loanInterest)}</b>`:''}${L.loanRepay?`<span>贷款本金</span><b>−${yuan(L.loanRepay)}</b>`:''}`)+`<span>游客消费</span><b>+${yuan(touristIncome)}</b>`+ledgerMore();
 const tBox=$('#treasury-box');tBox.hidden=Boolean(sim.free);
 if (sim.day>=30 && L.funding) $('#ledger').insertAdjacentHTML('beforeend', FUNDING_KEYS.filter(k=>L.funding![k]>0).map(k=>`<span>${fundingExpenseLabel(k)}</span><b>−${yuan(L.funding![k])}</b>`).join(''));
 if(!sim.free)$('#treasury-sum').textContent=`授信 ${yuan(creditLimit(sim))} · 在贷 ${sim.loans.length} 笔${sim.austerity.active?' · 紧缩中':''}`;
 hudFrame();
 {const on=sim.lines.length>0,all=analysis?.traffic.commuters??0,riders=analysis?.traffic.transit.residentRiders??0,pct=all?Math.round(100*riders/all):0,xf=analysis?.traffic.transit.transfers??0,trams=sim.lines.filter(l=>l.mode==='tram').length,t=on?`公共交通 · 今日 ${riders} 人乘公共交通上班，占通勤 ${pct}%${xf?`，其中 ${xf} 人换乘一次`:''}，${sim.lines.length} 条线路${trams?`（电车 ${trams} 条）`:''}。点击看公共交通`:'公共交通 · 还没有线路（小镇解锁，用「公交」工具建站连线）。点击看公共交通';$('#bus').textContent=on?`${pct}%`:'—';$('#rail-bus .info-tip').textContent=t;$('#rail-bus').setAttribute('aria-label',t);}
 if(tool==='transit')renderLines();
 $('#date').textContent=dateLabel(sim.day);paintFestChip();$('#jobs').textContent=`${sim.pop}/${sim.jobs}`;
 // #53: residents arrive from outside over roads that reach the map edge.
 $('.city-pop').title=analysis&&!analysis.gates?'没有道路通往地图边缘：城外的人搬不进来':`今日从城外迁入 ${sim.movedIn} 人`;
 {const t=jobsTip(sim.pop,analysis?.traffic.employment);$('#rail-jobs .info-tip').textContent=t;$('#rail-jobs').setAttribute('aria-label',t);}
 // #53: food residents got / food they need, per day; the tip breaks it down.
 {const f=sim.food,rows=industryRows(industryInput()),bad=rows.filter(r=>r.short&&r.short!=='out');$('#food').textContent=f.need?`${kilo(Math.round(f.sold))}/${kilo(Math.round(f.need))}`:'—';$('#rail-food').classList.toggle('warn',bad.length>0);
  // The rail entry opens the flow diagram; detailed bottleneck reasons belong to its stations.
  const more=rows.filter(r=>r.want>=1).map(r=>`${r.name}买到 ${Math.round(r.fed*100)}%`).join('，');
  const t=f.need?`产业 · ${more}。点击看产业面板`:'产业 · 还没有居民。点击看产业面板';$('#rail-food .info-tip').textContent=t;$('#rail-food').setAttribute('aria-label',t);
  if(industryDialog().open)paintIndustry(industryInput());}
 const u=analysis?.utility;$('#power').textContent=u?`${kilo(u.demand)}/${kilo(u.capacity)}`:'—';$('#rail-power').classList.toggle('warn',!!u&&u.demand>u.capacity);
 if(serviceDialog().open)paintServices(city,sim,analysis);
 if(peopleDialog().open)paintPeople(city,sim,analysis,{id:selectedId,street:selectedStreet});
 if(ledgerDialog().open)paintLedger(city,sim,analysis);
 [sim.demand.r,sim.demand.c,sim.demand.i].forEach((v,i)=>{const e=$(`#d${i}`);e.style.width=`${Math.abs(v)*50}%`;e.style.left=v>=0?'50%':`${50-Math.abs(v)*50}%`;e.classList.toggle('neg',v<0);});
 const m=MILESTONES[sim.milestone],next=MILESTONES[sim.milestone+1];
 $('#ms-name').textContent=m.name;$('.city-box').title=`${sim.cityName} · ${m.line}`;const nameEl=$('#city-name') as HTMLInputElement;if(nameEl && document.activeElement!==nameEl)nameEl.value=sim.cityName===DEFAULT_CITY_NAME?'':sim.cityName;
 $('#ms-fill').style.width=next?`${Math.min(100,(sim.pop-m.pop)/(next.pop-m.pop)*100)}%`:'100%';
 $('#ms-count').textContent=next?`${sim.pop} / ${next.pop}`:'';$('#ms-next').textContent=next?`下一站「${next.name}」`:'所有里程碑都达成了';
 $('#ms-next').title=next?.unlocks.length?`解锁${next.unlocks.map(u=>UNLOCK_LABEL[u]).join('、')}`:'';
 updateGuide();
}

// —— M6 batch 3: alerts, problem markers, demand tips, WASD; #28: locating ——
let problems:Problem[]=[];
let problemKey='';
// Where each alert last pointed, so repeated clicks step through every spot; and the spot being shown.
const cursor=new Map<string,number>();
let focus:{spot:Spot;at:number}|null=null,selectedLot:{x:number;y:number}|null=null;
function visibleRect(){const top=document.querySelector('.topbar')!.getBoundingClientRect().bottom,dock=document.querySelector('.dock')!.getBoundingClientRect().top,rail=document.querySelector('.info-rail')!.getBoundingClientRect().right;
 return {x0:Math.min(rail,innerWidth/3),y0:top,x1:innerWidth,y1:Math.max(top+120,dock)};}
function locate(spot:Spot,what:string){
 camera=centerOn(spot,visibleRect(),camera.zoom);focus={spot,at:performance.now()};
 const b=spot.id!=null?city.buildings.get(spot.id):undefined;if(b)showBuildingCard(b);else if(!showLotCard(spot.tx,spot.ty))hideBuildingCard();
 paintProblems();render();status(`已定位：${what}`);
}
function step(key:string,n:number,dir:1|-1){const i=cursor.has(key)?cycle(cursor.get(key)!,n,dir):dir===1?0:n-1;cursor.set(key,i);return i;}
function problemSpot(p:Problem):Spot{return {x:p.x,y:p.y,w:p.w,d:p.d,tx:p.x,ty:p.y,id:p.id,tiles:1};}
// The next festival beside the date (#82): its countdown, a notice when it is a week away, and what makes it lively.
let festChipKey='';
function paintFestChip(){
 const tier=fundingOf(sim).festival;
 const key=`${sim.day}|${cityVersion}|${sim.festLast.join(',')}|${tier}`;if(key===festChipKey)return;festChipKey=key;
 const c=festivalChip(sim.day),on=festivalOn(sim.day),f=on?.fest??nextFestival(sim.day).fest,i=FESTIVALS.indexOf(f),L=liveliness(city,sim,f.id);
 const last=sim.festLast[i],tip=`${f.name}（${f.month} 月 ${f.date} 日起，${FESTIVAL_DAYS} 天）看${f.looks}：${L.parts.map(p=>`${p.label} ${p.have} / ${p.full}`).join('，')}。${tier==='none'?'':`节日经费：${FESTIVAL_FUND[tier].label}。`}${last?`上一次来了 ${last.toLocaleString('zh-CN')} 人。`:'还没有办过。'}`;
 const e=$('#fest');e.textContent=c.text;e.classList.toggle('soon',c.soon);e.classList.toggle('on',c.on);e.title=tip;e.setAttribute('aria-label',`${c.text}。${tip}`);
}
let festSaid='';
function festNotice(day:number){
 const on=festivalOn(day),year=Math.floor(day/360);
 if(on){const k=`on|${year}|${on.fest.id}`;if(festSaid!==k&&on.dayOf===1){festSaid=k;party('small');status(`${on.fest.name}开始了。街上挂起了灯笼，路边摆出了屋台。`);}return;}
 const nx=nextFestival(day),k=`soon|${Math.floor((day+nx.inDays)/360)}|${nx.fest.id}`;
 if(nx.inDays<=7&&festSaid!==k){festSaid=k;status(`再过 ${nx.inDays} 天是${nx.fest.name}。${nx.fest.looks}越多，越热闹。`);}
}
function updateAlerts(){
 problems=collectProblems(city,analysis);
 const sum=summarizeProblems(problems);
 const ne=sim.pendingEvent&&!eventDlg.open?sim.pendingEvent:'';
 const box=$('#alerts');
 // Rebuilt only when the chips' markup changes (not on every snapshot), so a chip under the pointer stays clickable.
 const bits:string[]=[];
 if(sim.yearReport&&sim.yearSeen!==sim.yearReport.day){
  bits.push('<button type="button" class="chip" data-alert="yearbook">✧ 年度小结，写好了</button>');
  bits.push('<button type="button" class="chip" data-alert="yearDismiss" aria-label="收起年度小结提醒">✕</button>');
 }
 if(!sim.free&&sim.austerity.active)bits.push('<button type="button" class="chip bad" data-alert="austerity" title="连续 3 个月底资金为负触发紧缩：停批新建与新贷款、预算上限 100%，月底资金转正自动解除">⚠ 财政紧缩中</button>');
 if(sum.noUtility)bits.push(`<button type="button" class="chip warn" data-alert="noUtility" title="点击轮流定位每一处">⚡ ${sum.noUtility} 处无水电</button>`);
 if(sum.abandoned)bits.push(`<button type="button" class="chip bad" data-alert="abandoned" title="点击轮流定位每一处">🏚 ${sum.abandoned} 栋空置</button>`);
 const fc=cashForecast(sim);
 if(!fc.free&&(fc.alreadyOut||fc.depletionMonths!==null)){
  const t=fc.alreadyOut?'资金已见底':`预计 ${fc.depletionMonths} 个月后（${fc.depletionMonthLabel}）资金见底`;
  bits.push(`<button type="button" class="chip bad" data-alert="cash" title="点击打开财政账本">${t}</button>`);
 }
 if(ne)bits.push(`<button type="button" class="chip warn" data-alert="event" title="有一件城市小事等你决定，点击处理">✧ 城市小事待处理</button>`);
 const key=bits.join('');
 if(key!==problemKey){
  problemKey=key;
  box.innerHTML=bits.join('');
  box.hidden=!bits.length;
  box.querySelectorAll<HTMLButtonElement>('[data-alert]').forEach(b=>b.onclick=()=>{
   const kind=b.dataset.alert!;
   if(kind==='yearbook'||kind==='yearDismiss'){
    const day=sim.yearReport?.day;
    if(day!==undefined)edit({t:'yearSeen',day});
    if(kind==='yearbook')openPeople(city,sim,analysis,{id:selectedId,street:selectedStreet});
    updateAlerts();saves.autoSave();return;
   }
   if(kind==='event'){reopenSoftEvent();return;}
   if(kind==='austerity'){closeDrawers();openLedger(city,sim,analysis);focusTreasury();return;}
   if(kind==='cash'){closeDrawers();openLedger(city,sim,analysis);return;}
   const list=problems.filter(x=>x.kind===kind);if(!list.length)return;
   const i=step(`alert:${kind}`,list.length,1),p=list[i];
   locate(problemSpot(p),`${p.label} · ${kind==='noUtility'?'没有水电':'空置 / 废弃边缘'}（${i+1} / ${list.length}）`);
  });
 }
 paintProblems();
}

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
let trendKey='',trendSpan:12|36=12;
function refreshTrends(){const h=sim.history,k=`${h.length}|${h[h.length-1]?.day??-1}|${sim.historyFrom}|${cityVersion}|${trendSpan}`;if(k===trendKey)return;trendKey=k;$('#trend-body').innerHTML=formatTrends(sim,trendSpan);}
document.querySelectorAll<HTMLButtonElement>('[data-trend-span]').forEach(b=>b.onclick=()=>{
 sound.click();
 trendSpan=Number(b.dataset.trendSpan)===36?36:12;
 document.querySelectorAll<HTMLButtonElement>('[data-trend-span]').forEach(x=>x.setAttribute('aria-pressed',x.dataset.trendSpan===String(trendSpan)?'true':'false'));
 refreshTrends();
});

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
function simChanged(){updateAlerts();refreshDemandTips();refreshTrends();refreshExpand();}

// Tutorial & contextual hint card (#77): advance tutorial steps when active; otherwise show at most one due hint with "带我去".
const HINTS_KEY='dreamcity.hints';
function readSeenHints():Set<string>{try{const raw=localStorage.getItem(HINTS_KEY);const a=raw?JSON.parse(raw):[];return new Set(Array.isArray(a)?a.filter((x):x is string=>typeof x==='string'):[]);}catch{return new Set();}}
const seenHints=readSeenHints();
const saveSeenHints=()=>{try{localStorage.setItem(HINTS_KEY,JSON.stringify([...seenHints]));}catch{}};
let inDemo=true,foodLowDays=0,activeHint:Hint|null=null;
function updateGuide(){guideStep();placeBuildingCard();}
function guideStep(){
 const card=$('#guide'),actions=$('#guide-actions'),skip=$('#guide-skip');
 document.querySelectorAll('.guide-pulse').forEach(e=>e.classList.remove('guide-pulse'));
 if(sim.tutorial>=0&&sim.tutorial<TUTORIAL.length){
  activeHint=null;actions.hidden=true;skip.textContent='跳过';skip.setAttribute('aria-label','跳过引导');
  const k=counts(city);let at=sim.tutorial;
  while(at<TUTORIAL.length&&TUTORIAL[at].done(k,sim))at++;
  if(at!==sim.tutorial){sound.coin();edit({t:'tutorial',step:at<TUTORIAL.length?at:-1});}
  if(at>=TUTORIAL.length){card.hidden=true;status('引导完成。剩下的，就按你喜欢的样子慢慢建吧。');return;}
  const t=TUTORIAL[sim.tutorial];card.hidden=false;
  $('#guide-step').textContent=`新手引导 ${sim.tutorial+1} / ${TUTORIAL.length}`;$('#guide-title').textContent=t.title;$('#guide-body').textContent=t.body;
  if(t.tool!=='select')document.querySelector(`[data-tool="${t.tool}"]`)?.classList.add('guide-pulse');
  if(t.service)document.querySelector(`[data-service="${t.service}"]`)?.classList.add('guide-pulse');
  if(t.waitForTime&&!speed)document.querySelector(`[data-speed="${lastSpeed}"]`)?.classList.add('guide-pulse');
  return;
 }
 const suppressed=inDemo||stress||photoOn()||celeb.active||expandView||!!sim.pendingEvent||document.querySelector('dialog[open]')!==null;
 const next=suppressed?null:dueHints({city,sim,analysis,seen:seenHints,foodLowDays,demo:inDemo})[0]??null;
 activeHint=next;
 if(!next){card.hidden=true;actions.hidden=true;return;}
 card.hidden=false;actions.hidden=false;skip.textContent='知道了';skip.setAttribute('aria-label','知道了，不再提示这条');
 $('#guide-step').textContent='城市提示';$('#guide-title').textContent=next.title;$('#guide-body').textContent=next.body;$('#guide-go').textContent=`${next.goLabel} ›`;
 if(next.target.tool&&next.target.tool!=='select')document.querySelector(`[data-tool="${next.target.tool}"]`)?.classList.add('guide-pulse');
 if(next.target.service)document.querySelector(`[data-service="${next.target.service}"]`)?.classList.add('guide-pulse');
 if(next.target.layer&&next.target.layer!=='none')document.querySelector(`.info-btn[data-info="layer:${next.target.layer}"]`)?.classList.add('guide-pulse');
}

function refreshUnlocks(){refreshExpand();
 // Challenge rules (#84): locked tiles say why; a locked pick falls back to one the map allows.
 {const f=paintLocks(sim,indZone,roadLevel);indZone=f.indZone;roadLevel=f.roadLevel;}paintChallengeNote(city,sim);
 document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>{const k=b.dataset.service as Facility,open=canUse(sim,k),info=facilityInfo(k);b.disabled=!open;b.classList.toggle('locked',!open);
  // Landmarks (#78): no upkeep, one per city.
  const built=isLandmark(k)&&!!landmarkIn(city,k);b.classList.toggle('built',built);
  b.querySelector('span')!.textContent=!open?`居民 ${MILESTONES[unlockLevel(k)].pop} 解锁`:built?'已建成 · 每城一座':`¥${info.cost.toLocaleString('zh-CN')}${info.upkeep?` · 月 ¥${info.upkeep}`:' · 3×3'}`;});
 // #78: the 标准 / 大型 switch appears once a large facility is unlocked (城区); before that the panel stays as it was.
 if(!largeFacilitiesAvailable()&&serviceSize==='large')serviceSize='small';
 if(!canUse(sim,serviceKind)&&(isLarge(serviceKind)||isFreight(serviceKind)||isPassenger(serviceKind))&&!largeFacilitiesAvailable())selectService('utility');
 else paintFacilityGroups();
 const bus=canUse(sim,'bus'),tram=canUse(sim,'tram');document.querySelectorAll<HTMLButtonElement>('[data-transit]').forEach(b=>b.classList.toggle('locked',!bus||(!tram&&TRAM_MODES.includes(b.dataset.transit as TransitMode))||(b.dataset.transit==='ferry'&&!canUse(sim,'ferry'))));
 if(tool==='transit')selectTransitMode(transitMode);
}
let bannerTimer=0;
function celebrate(m:Milestone){
 $('#banner-name').textContent=m.name;$('#banner-line').textContent=m.line;
 $('#banner-reward').textContent=sim.free?'自由建造 · 只记下这一刻':[m.reward?`奖励 ${yuan(m.reward)}`:'',m.unlocks.length?`解锁 ${m.unlocks.map(u=>UNLOCK_LABEL[u]).join('、')}`:''].filter(Boolean).join(' · ');
 const b=$('#banner');b.hidden=false;b.classList.remove('show');void b.offsetWidth;b.classList.add('show');clearTimeout(bannerTimer);bannerTimer=window.setTimeout(()=>{b.hidden=true;},6000);
 sound.milestone();refreshUnlocks();
 const id=cityId,level=MILESTONES.findIndex(x=>x.pop===m.pop);if(id&&level>0)albumDue.push({id,level,name:m.name});
 party('big');
}
// The album picture of a milestone waits for the celebration's pull-out to finish, so its one-off render cost lands while the
// camera holds on the whole city (or at once when there is no camera move). Taken in celebrationFrame.
let albumDue:{id:string;level:number;name:string}[]=[];
function builtBox(){let x0=city.size,y0=city.size,x1=0,y1=0;for(const b of city.buildings.values()){x0=Math.min(x0,b.x);y0=Math.min(y0,b.y);x1=Math.max(x1,b.x+b.w);y1=Math.max(y1,b.y+b.d);}return x1>x0?{x0,y0,x1,y1}:null;}
// ?e2e runs keep the camera still (tests click tiles through it) unless ?celebrate asks for the full show.
let stillWhy=''; // why the last celebration kept the camera still (harness / tests)
const celebCamera=!E2E||new URLSearchParams(location.search).has('celebrate');
function party(size:CelebSize){
 if(reducedMotion.matches){stillWhy='reduced';return;} // only the banner
 const box=builtBox();
 stillWhy=size==='small'?'small':!celebCamera?'e2e':!box?'empty':photoOn()?'photo':expandView?'expand':down?'drag':dialogOpen()?'dialog':'';
 const move=!stillWhy;
 celeb.start(size,{...camera},move?wholeCity(box!,{w:innerWidth,h:innerHeight},camera,iso):null);
 $('#banner-skip').hidden=!celeb.moving;
}
function endParty(){const r=celeb.skip();if(r.camera){camera=r.camera;render();}$('#banner-skip').hidden=true;}
function celebrationFrame(dt:number){
 const f=celeb.frame(dt,{w:innerWidth,h:innerHeight});
 if(f.camera){camera=f.camera;render();}
 if(f.done)$('#banner-skip').hidden=true;
 const was=glow>0;glow=f.glow;if((glow>0)!==was)updateObjects();
 if(albumDue.length&&celeb.phase!=='out'){const due=albumDue;albumDue=[];for(const d of due)if(cityId===d.id)keepAlbumPhoto(d.id,d.level,d.name);}
}
// Any click, wheel or key skips. A click on the map while the camera is moving is swallowed (it would land somewhere the
// player did not aim); Esc only skips.
window.addEventListener('pointerdown',e=>{if(!celeb.active)return;const moving=celeb.moving;endParty();if(moving&&e.target===app.canvas){e.stopPropagation();e.preventDefault();}},{capture:true});
window.addEventListener('wheel',()=>{if(celeb.active)endParty();},{capture:true,passive:true});
window.addEventListener('keydown',e=>{if(!celeb.active||isModifier(e))return;endParty();if(e.key==='Escape'){e.stopPropagation();e.preventDefault();}},{capture:true});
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
// Asphalt by road level (#57): 街道, a paler 小路, a darker 大道.
const ROAD_FILL:Record<number,number>={1:0xe0d8cb,2:0xebe3d3,3:0xd3cabc};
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
 const sh=roadShape(city,x,y),level=city.level(x,y);if(sh.cross||(!sh.alongX&&!sh.alongY))return;
 // Road levels (#57): a 小路 is a narrow lane between paved verges with no centre line; a 大道 has two lanes each way and
 // street trees along its curbs. Both read at a glance next to an ordinary 街道.
 const L=LITTER[season],tree=(px:number,py:number)=>{const q=iso(px,py);ground.ellipse(q.x,q.y+1.5,5.5,2.6).fill({color:0x000000,alpha:.08});line(ground,q,{x:q.x,y:q.y-5},0x8a6a4f,1.6);ground.circle(q.x,q.y-8,6).fill(season==='winter'?0xe9efe8:season==='autumn'?0xe9b84a:0x8cc79a).stroke({color:0x5b4a3c,width:.8,alpha:.5});ground.circle(q.x-1.8,q.y-9.8,2.2).fill({color:0xffffff,alpha:.35});};
 if(level===2){
  if(sh.alongX){if(!isRoad(x,y-1))quad(ground,x,y,x+1,y+.2,L.walk);if(!isRoad(x,y+1))quad(ground,x,y+.8,x+1,y+1,L.walk);}
  else{if(!isRoad(x-1,y))quad(ground,x,y,x+.2,y+1,L.walk);if(!isRoad(x+1,y))quad(ground,x+.8,y,x+1,y+1,L.walk);}
  if(detail&&(x+y)%3===0){if(sh.alongX){if(!isRoad(x,y-1))tree(x+.5,y+.08);}else if(!isRoad(x-1,y))tree(x+.08,y+.5);}
  return;
 }
 // Street lamps every four tiles along the curb; their pools show at night.
 const lamp=(px:number,py:number)=>{const q=iso(px,py);lamps.ellipse(q.x,q.y,26,13).fill({color:0xffe2a0,alpha:.22});lamps.ellipse(q.x,q.y,13,6.5).fill({color:0xfff0c4,alpha:.35});};
 if(sh.alongX){if(!isRoad(x,y-1)&&x%4===0)lamp(x+.5,y+.2);if(!isRoad(x,y+1)&&x%4===2)lamp(x+.5,y+.8);}
 else{if(!isRoad(x-1,y)&&y%4===0)lamp(x+.2,y+.5);if(!isRoad(x+1,y)&&y%4===2)lamp(x+.8,y+.5);}
 const alongX=sh.alongX,crossAt=(dx:number,dy:number)=>isRoad(x+dx,y+dy)&&roadShape(city,x+dx,y+dy).cross;
 if(alongX?crossAt(1,0)||crossAt(-1,0):crossAt(0,1)||crossAt(0,-1)){for(let k=0;k<4;k++){const t=.08+k*.24;alongX?quad(ground,x+.2,y+t,x+.8,y+t+.13,0xfdfbf5):quad(ground,x+t,y+.2,x+t+.13,y+.8,0xfdfbf5);}return;}
 // Centre dashes: mid-tile on a single lane, on the seam between lanes on a wide road.
 const lane=(dx:number,dy:number)=>{if(!isRoad(x+dx,y+dy))return false;const s=roadShape(city,x+dx,y+dy);return !s.cross&&(alongX?s.alongX:s.alongY);};
 const before=alongX?lane(0,-1):lane(-1,0),after=alongX?lane(0,1):lane(1,0);
 if(level===3){
  // Bus lane (#108): the curb-side lane painted a soft brick red, with a white edge line and a 「BUS」-like dash every other tile.
  if(laneTiles[y*city.size+x]&1){const red=0xd9876a;
   if(alongX){if(!isRoad(x,y-1)){quad(ground,x,y,x+1,y+.33,red,.55);if(x%2===0)quad(ground,x+.3,y+.12,x+.7,y+.21,0xfdfbf5,.9);}if(!isRoad(x,y+1)){quad(ground,x,y+.67,x+1,y+1,red,.55);if(x%2===0)quad(ground,x+.3,y+.79,x+.7,y+.88,0xfdfbf5,.9);}}
   else{if(!isRoad(x-1,y)){quad(ground,x,y,x+.33,y+1,red,.55);if(y%2===0)quad(ground,x+.12,y+.3,x+.21,y+.7,0xfdfbf5,.9);}if(!isRoad(x+1,y)){quad(ground,x+.67,y,x+1,y+1,red,.55);if(y%2===0)quad(ground,x+.79,y+.3,x+.88,y+.7,0xfdfbf5,.9);}}
  }
  // Lane lines a third of the way in from each side, a double centre line on the seam of a two-tile avenue, trees on the verge.
  for(const t of [.33,.67])line(ground,alongX?iso(x+.15,y+t):iso(x+t,y+.15),alongX?iso(x+.55,y+t):iso(x+t,y+.55),0xfdfbf5,1.6);
  if(before)for(const d of [-.025,.025])line(ground,alongX?iso(x,y+d):iso(x+d,y),alongX?iso(x+1,y+d):iso(x+d,y+1),0xf2cf72,1.3);
  if(detail&&(alongX?x:y)%3===1){if(alongX){if(!isRoad(x,y-1))tree(x+.5,y-.12);if(!isRoad(x,y+1))tree(x+.5,y+1.12);}else{if(!isRoad(x-1,y))tree(x-.12,y+.5);if(!isRoad(x+1,y))tree(x+1.12,y+.5);}}
  return;
 }
 if(!before&&!after)line(ground,alongX?iso(x+.2,y+.5):iso(x+.5,y+.2),alongX?iso(x+.7,y+.5):iso(x+.5,y+.7),0xfdfbf5,2.2);
 else if(before)line(ground,alongX?iso(x+.2,y):iso(x,y+.2),alongX?iso(x+.7,y):iso(x,y+.7),0xfdfbf5,2.2);
 if(detail&&r()<.03*LITTER[season].n){const q=iso(x+r(),y+r());ground.ellipse(q.x,q.y,2,1.1).fill(LITTER[season].color);}
}
// Tram track (#108 step 2): a bed and two rails from the tile's centre towards each neighbour with track (along the road on a
// straight, every way at a crossing or a bend). On a 街道 the rails sit in a band of grey setts; on a 大道 on a green median
// with sleepers. Where the track crosses another road, a yellow box and white stripes mark the level crossing.
function paintTrack(x:number,y:number,detail:boolean){
 const S=city.size;if(!(laneTiles[y*S+x]&2))return;
 const has=(dx:number,dy:number)=>city.inside(x+dx,y+dy)&&(laneTiles[(y+dy)*S+x+dx]&2)!==0;
 const sh=roadShape(city,x,y),avenue=city.level(x,y)===3,open=sh.cross||(!sh.alongX&&!sh.alongY);
 let dirs=([[1,0],[-1,0],[0,1],[0,-1]] as const).filter(([dx,dy])=>has(dx,dy)&&(open||(sh.alongX?dy===0:dx===0))).map(d=>[d[0],d[1]] as [number,number]);
 if(!dirs.length)dirs=sh.alongY&&!sh.alongX?[[0,1],[0,-1]]:[[1,0],[-1,0]];
 const w=avenue?.21:.15,bed=avenue?(season==='winter'?0xe3ebe2:season==='autumn'?0xc9cf8a:0x9fcf94):0xc2b9ad,cx=x+.5,cy=y+.5;
 quad(ground,cx-w,cy-w,cx+w,cy+w,bed,.95);
 for(const [dx,dy] of dirs)quad(ground,dx<0?x:dx>0?cx:cx-w,dy<0?y:dy>0?cy:cy-w,dx<0?cx:dx>0?x+1:cx+w,dy<0?cy:dy>0?y+1:cy+w,bed,.95);
 for(const [dx,dy] of dirs){const px=-dy,py=dx;
  if(detail)for(const t of avenue?[.12,.26,.4]:[.2,.4]){const sx=cx+dx*t,sy=cy+dy*t;line(ground,iso(sx+px*.13,sy+py*.13),iso(sx-px*.13,sy-py*.13),avenue?0x9b8068:0xa99f93,avenue?1.6:1);}
  for(const o of [-.065,.065])line(ground,iso(cx+px*o,cy+py*o),iso(cx+dx*.5+px*o,cy+dy*.5+py*o),0x6f6560,1.3);}
 if(sh.cross){const q=[iso(x+.1,y+.1),iso(x+.9,y+.1),iso(x+.9,y+.9),iso(x+.1,y+.9)];ground.poly(q.flatMap(t=>[t.x,t.y])).stroke({color:0xf2cf72,width:1.6,alpha:.95});
  if(detail){const along=dirs.some(([dx])=>dx!==0);for(const k of [.2,.8])for(let j=0;j<3;j++){const t=.32+j*.14;along?quad(ground,x+k-.04,y+t,x+k+.04,y+t+.07,0xfdfbf5,.9):quad(ground,x+t,y+k-.04,x+t+.07,y+k+.04,0xfdfbf5,.9);}}}
}
// --- Ground chunks ----------------------------------------------------------------
// The static ground (tiles, roads, lamp pools, sidewalk details) is painted once per 32×32 chunk and kept as retained geometry,
// so panning only flips visibility. A chunk is repainted when a tile within 7 of it changes (the dissolve and road markings
// look that far), or when the season, grid or detail level changes. Info layers are a separate chunked overlay.
// Each chunk keeps a detailed and a far-zoom version, so zooming across the 50% threshold does not throw the cache away.
type Lod={g:Graphics;l:Graphics;key:string;dirty:boolean};
type Chunk={cx:number;cy:number;lod:[Lod,Lod];info:Graphics;infoOf:Analysis|null;infoLayer:Layer};
let chunks:Chunk[]=[],chunkN=0,shadow=new Uint8Array(0),chunkBuilds=0,chunkMs=0,groundPending=false;
// Bus lanes (bit 1) and tram track (bit 2, #108 step 2) as a per-tile mask, and what the chunks last painted of it (the road
// code above has no bit to spare).
let laneTiles=new Uint8Array(0),laneShadow=new Uint8Array(0);
const MARGIN=7,CHUNK_BUDGET_MS=8;
function resetChunks(){
 for(const c of chunks){for(const v of c.lod){v.g.destroy();v.l.destroy();}c.info.destroy();}
 chunkN=Math.ceil(city.size/CHUNK);chunks=[];shadow=new Uint8Array(city.size*city.size).fill(255);laneShadow=new Uint8Array(city.size*city.size).fill(255);
 const lod=():Lod=>{const v={g:new Graphics(),l:new Graphics(),key:'',dirty:true};v.g.visible=v.l.visible=false;return v;};
 for(let cy=0;cy<chunkN;cy++)for(let cx=0;cx<chunkN;cx++){const c:Chunk={cx,cy,lod:[lod(),lod()],info:new Graphics(),infoOf:null,infoLayer:'none'};c.info.visible=false;chunks.push(c);}
 // Back to front, so details overhanging a chunk edge sit under the chunk in front.
 for(const c of [...chunks].sort((a,b)=>a.cx+a.cy-(b.cx+b.cy))){for(const v of c.lod){groundLayer.addChild(v.g);lampLayer.addChild(v.l);}infoLayer.addChild(c.info);}
 markChanges();
}
// Diff a per-tile code (road, zone, occupied) against the last painted state; dirty every chunk within MARGIN of a change.
function markChanges(){
 const S=city.size;let any=false;
 laneTiles=new Uint8Array(S*S);for(const i of sim.lanes)if(i<S*S)laneTiles[i]=1;for(const i of sim.tracks)if(i<S*S)laneTiles[i]|=2;
 // Bit 128: the tile's block is still closed (#58), so buying a block repaints its fog away.
 for(let i=0;i<S*S;i++){const code=city.roads[i]|city.zones[i]<<2|(city.cells[i]?64:0)|(city.open[city.blockOf(i%S,(i/S)|0)]?0:128);if(code===shadow[i]&&laneTiles[i]===laneShadow[i])continue;shadow[i]=code;laneShadow[i]=laneTiles[i];any=true;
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
  // Water (#58) is painted everywhere, developed or not; a bridge is a road on top of it.
  if(city.terrain[i]){paintWater(x,y,r,detail);if(road){paintBridge(x,y,road,r,detail);}continue;}
  if(dist>=3){
   // Speckled dissolve: fewer, fainter grains further out.
   if(dist<7){const n=(7-dist)*(detail?9:4);for(let k=0;k<n;k++){const q=iso(x+r(),y+r());ground.circle(q.x,q.y,.8+r()*1.2).fill({color:r()<.15?CONFETTI[(r()*4)|0]:0xe9d9b4,alpha:.5-dist*.05});}}
   if(grid)ground.poly(pts.flatMap(t=>[t.x,t.y])).stroke({color:0xd9ccb0,width:.6,alpha:.5});
   continue;
  }
  const sidewalk=!road&&!zone&&(isRoad(x+1,y)||isRoad(x-1,y)||isRoad(x,y+1)||isRoad(x,y-1));
  ground.poly(pts.flatMap(t=>[t.x,t.y])).fill(road?ROAD_FILL[road]??0xe0d8cb:sidewalk?L.walk:L.ground);
  if(zone&&!road&&!city.cells[i]){
   // Empty zoned lot: soft tint with an inset outline.
   quad(ground,x,y,x+1,y+1,ZONE_COLOR[zone],.22);
   const q=[iso(x+.12,y+.12),iso(x+.88,y+.12),iso(x+.88,y+.88),iso(x+.12,y+.88)];ground.poly(q.flatMap(t=>[t.x,t.y])).stroke({color:ZONE_COLOR[zone],width:1.2,alpha:.7});
  }else if(dist===2&&!sidewalk&&!road){for(let k=0;k<10;k++){const q=iso(x+r(),y+r());ground.circle(q.x,q.y,1.4).fill({color:0xfbf7ee,alpha:.9});}}
  if(grid)ground.poly(pts.flatMap(t=>[t.x,t.y])).stroke({color:0xc9bfa5,width:.6,alpha:.6});
  if(road){paintRoad(x,y,r,detail);paintTrack(x,y,detail);continue;}
  if(sidewalk&&detail){
   // Paving seams and fallen ginkgo leaves.
   line(ground,iso(x+.5,y),iso(x+.5,y+1),0xe2cc9f,.8);line(ground,iso(x,y+.5),iso(x+1,y+.5),0xe2cc9f,.8);
   for(let k=0,n=(r()*L.n)|0;k<n;k++){const q=iso(x+r(),y+r());ground.ellipse(q.x,q.y,2.2,1.3).fill(L.color);}
   if(r()<.07&&!city.cells[i]&&!city.at(x-1,y)&&!city.at(x,y-1)&&!city.at(x-1,y-1))person(x+.5,y+.5,r);
  }else if(detail&&!zone){
   for(let k=0;k<3;k++)if(r()<.5){const q=iso(x+r(),y+r());ground.circle(q.x,q.y,1.1).fill({color:CONFETTI[(r()*4)|0],alpha:.75});}
  }
 }
// Closed blocks (#58) sit under a pale paper fog with soft hatching; the expansion view outlines the ones for sale.
 if(!city.open[city.blockOf(c.cx*CHUNK,c.cy*CHUNK)]){const x0=c.cx*CHUNK,y0=c.cy*CHUNK,x1=Math.min(S,x0+CHUNK),y1=Math.min(S,y0+CHUNK);
  quad(ground,x0,y0,x1,y1,0xe4ddcf,.5);
  if(detail)for(let k=2;k<CHUNK*2;k+=4){const a=Math.min(k,CHUNK),b=Math.max(0,k-CHUNK);line(ground,iso(x0+a,y0+b),iso(x0+b,y0+a),0xd9ccb0,.7);}}
}
// Water (#58): macaron blue with polka dots and a darker shoreline; ice with hairline cracks in winter.
const WATER_FILL:Record<Season,number>={spring:0xa9dcee,summer:0x9fd6ee,autumn:0xa6d4e6,winter:0xe2eff4};
function paintWater(x:number,y:number,r:()=>number,detail:boolean){
 const pts=[iso(x,y),iso(x+1,y),iso(x+1,y+1),iso(x,y+1)],ice=season==='winter';
 ground.poly(pts.flatMap(t=>[t.x,t.y])).fill(WATER_FILL[season]);
 if(detail){if(ice){if(r()<.25)line(ground,iso(x+r(),y+r()),iso(x+r(),y+r()),0xffffff,.8);}
  else{for(let k=0;k<2;k++){const q=iso(x+.2+r()*.6,y+.2+r()*.6);ground.circle(q.x,q.y,1.3+r()).fill({color:0xffffff,alpha:.45});}
   if(r()<.06){const q=iso(x+.5,y+.5);ground.ellipse(q.x,q.y,7,1.6).fill({color:0xffffff,alpha:.55});}}}
 const land=(dx:number,dy:number)=>city.inside(x+dx,y+dy)&&!city.water(x+dx,y+dy),shore=ice?0xb5cfda:0x6fb3cf;
 if(land(0,-1))line(ground,iso(x,y),iso(x+1,y),shore,1.6);
 if(land(-1,0))line(ground,iso(x,y),iso(x,y+1),shore,1.6);
 if(land(0,1))line(ground,iso(x,y+1),iso(x+1,y+1),shore,1.6);
 if(land(1,0))line(ground,iso(x+1,y),iso(x+1,y+1),shore,1.6);
}
// A bridge: the road deck of its level over the water, with wooden railings where the deck has no road beside it.
function paintBridge(x:number,y:number,level:number,r:()=>number,detail:boolean){
 quad(ground,x,y+.05,x+1,y+.95,0x000000,.06);
 ground.poly([iso(x,y),iso(x+1,y),iso(x+1,y+1),iso(x,y+1)].flatMap(t=>[t.x,t.y])).fill(ROAD_FILL[level]??0xe0d8cb);
 paintRoad(x,y,r,detail);paintTrack(x,y,detail);
 const rail=(a:Point,b:Point)=>{line(ground,a,b,0xa47e60,2);if(detail)for(const t of [.15,.5,.85]){const q={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};line(ground,q,{x:q.x,y:q.y-4},0x8a6a4f,1.4);}};
 if(!isRoad(x,y-1))rail(iso(x,y+.06),iso(x+1,y+.06));
 if(!isRoad(x,y+1))rail(iso(x,y+.94),iso(x+1,y+.94));
 if(!isRoad(x-1,y))rail(iso(x+.06,y),iso(x+.06,y+1));
 if(!isRoad(x+1,y))rail(iso(x+.94,y),iso(x+.94,y+1));
}
const isServiceLayer=(l:Layer):l is Exclude<ServiceKind,'utility'>|'highschool'=>l==='highschool'||SERVICE_KINDS.some(k=>k!=='utility'&&k===l);
// Info layer tint for one chunk, from the latest analysis the worker sent.
function paintInfo(c:Chunk){
 const g=c.info,S=city.size;g.clear();
 if(layer==='none')return;
 const a=analysis;
 const prev=(layer==='library'||isServiceLayer(layer))&&coveragePreview&&coveragePreview.kind===layer?coveragePreview:null;
 const library=layer==='library'?a?.library:null;
 // 公共交通 (#57, #108): stops' walking catchment, with each running line's route in its own colour on top.
 if(layer==='transit'&&a&&routeOf?.a!==a)routeOf={a,c:routeColors(a.transit.plan,S*S)};
 const m=layer==='library'?(prev?.cov??null):layer==='traffic'?null:layer==='transit'?a?.transit.cover??null:isServiceLayer(layer)?(prev?.cov??a?.coverage[layer]??null):a?a[layer]:null;
 if(!m&&!library&&(layer!=='traffic'||!a))return;
 for(let y=c.cy*CHUNK;y<Math.min(S,(c.cy+1)*CHUNK);y++)for(let x=c.cx*CHUNK;x<Math.min(S,(c.cx+1)*CHUNK);x++){
  const i=y*S+x;if(Math.min(dev[i],x,y,S-1-x,S-1-y)>=3&&!(layer==='transit'&&routeOf&&routeOf.c[i]>=0))continue;
  if(library&&!prev)quad(g,x,y,x+1,y+1,ramp(library.get(i)??0,false),.62);
  else if(!m){if(city.roads[i])quad(g,x,y,x+1,y+1,ramp(loadOf(city.roads,a!.traffic.flow,i,(laneTiles[i]&1)===1)/1.2,true),.8);} // full = this level's own capacity (#57)
  // Low values keep the rose end of the ramp (an uncovered block reads as red); cells the planned facility adds turn mint.
  else if(layer==='transit'&&routeOf&&routeOf.c[i]>=0)quad(g,x,y,x+1,y+1,routeOf.c[i],.9);
  else if(prev&&prev.gain[i])quad(g,x,y,x+1,y+1,0x6ec4a0,.75);
  else if(m[i]>=0)quad(g,x,y,x+1,y+1,ramp(m[i],BAD_HIGH.has(layer)),.62); // supply layers are -1 off their chain's buildings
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
const lookOf=(b:Building)=>b.kind==='station'?{...b,railAxis:(b.x===0||b.x+b.w===city.size?'x':'y') as 'x'|'y'}:isSeamlessPlot(b.kind)?{...b,plotMask:plotMaskOf(city,b)}:b;
function updateObjects(){
 const b=visibleBounds(),key=`${b.x0},${b.y0},${b.x1},${b.y1}|${cityVersion}|${season}|${night>0||glow>0}`;
 if(key===objectsKey){applyLight();return;}objectsKey=key;
 if(sortedKey!==`${cityVersion}|${season}`){sortedKey=`${cityVersion}|${season}`;
  // Footprint-centre order (core.ts drawOrder), checked up to 3×3 / 4×4 in tests/occlusion.test.ts.
  sortedAll=[...city.buildings.values()].sort(drawOrder);
  for(const [id,s]of sprites){const bb=city.buildings.get(id);if(!bb||artKey(lookOf(bb),season,facadeOf())!==s.key){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();sprites.delete(id);}}
  // Season / city change drops old art keys; keep only textures still referenced by remaining sprites (#29).
  cache.retain(new Set([...sprites.values()].map(s=>s.key)));}
 ordered=[];
 for(const e of sortedAll)if(e.x+e.w>=b.x0&&e.x<=b.x1&&e.y+e.d>=b.y0&&e.y<=b.y1)ordered.push(e);
 const list:Sprite[]=[];
 for(const bd of ordered){
  let s=sprites.get(bd.id);
  if(!s||(!s.lit&&(night>0||glow>0))){
   const o=iso(bd.x,bd.y),look=lookOf(bd);
   if(!s){const art=cache.get(look,season,facadeOf());s={sprite:new Sprite(art.texture),flag:null,flags:null,lit:null,key:artKey(look,season,facadeOf()),bx:o.x+art.x,by:o.y+art.y,h:art.texture.height};s.sprite.position.set(o.x+art.x,o.y+art.y);
    if(art.flags){s.flags=[art.flags[0].texture,art.flags[1].texture];s.flag=new Sprite(s.flags[0]);s.flag.position.set(o.x+art.flags[0].x,o.y+art.flags[0].y);}sprites.set(bd.id,s);}
   if(!s.lit&&(night>0||glow>0)){const lit=cache.lit(look,season,facadeOf());if(lit){s.lit=new Sprite(lit.texture);s.lit.position.set(o.x+lit.x,o.y+lit.y);}}
  }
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
function lifeWalkers(){return pedestrians.walkers.filter(w=>{const p=iso(w.x,w.y),x=camera.x+p.x*camera.zoom,y=camera.y+p.y*camera.zoom;return x>=0&&x<=innerWidth&&y>=20&&y<=innerHeight;});}
function placeWalkers(){
 for(const g of walkerPool){g.clear();g.parent?.removeChild(g);}
 const spots:LifeWalker[]=[...vehicles.walkers,...lifeWalkers()].sort((a,b)=>(a.x+a.y)-(b.x+b.y));if(!spots.length)return;
 const keys=ordered.map(depthKey);
 for(let start=0,used=0;start<spots.length;used++){
  const depth=2*(spots[start].x+spots[start].y);let lo=0,hi=keys.length;
  while(lo<hi){const m=(lo+hi)>>1;if(keys[m]<=depth)lo=m+1;else hi=m;}
  const limit=lo<keys.length?keys[lo]:Infinity;let end=start+1;while(end<spots.length&&2*(spots[end].x+spots[end].y)<limit)end++;
  const g=walkerPool[used]??(walkerPool[used]=new Graphics());g.tint=tint;
  for(let k=start;k<end;k++)drawLifeWalker(g,spots[k]);
  const next=lo<ordered.length?sprites.get(ordered[lo].id)?.sprite:undefined;
  if(next?.parent===objects)objects.addChildAt(g,objects.getChildIndex(next));else objects.addChild(g);
  start=end;
 }
}
// A building touched down (growth.ts): dust along its front edges, its signs flash if it is a shop, a tree sways. Only when
// zoomed in enough to see it; the caps in growth.ts keep a burst of growth cheap.
function landing(bd:Building){
 if(camera.zoom<.45||reducedMotion.matches)return;
 const o=iso(bd.x,bd.y),art=cache.get(lookOf(bd),season,facadeOf());
 growth.land([iso(bd.x,bd.y+bd.d),iso(bd.x+bd.w,bd.y+bd.d),iso(bd.x+bd.w,bd.y)],art.signs.map(p=>({x:o.x+p.x,y:o.y+p.y})));
 if(bd.kind==='tree')growth.plant(bd.id,performance.now());
}
const brighten=(c:number,k:number)=>{const m=(s:number)=>Math.round(((c>>s)&255)*(1-k)+255*k);return m(16)<<16|m(8)<<8|m(0);};
function applyLight(){
 groundLayer.tint=tint;cars.tint=tint;trainLayer.tint=tint;fx.tint=tint;lampLayer.alpha=night;festive.ground.tint=tint;festive.air.tint=tint;festive.glow.alpha=night;festive.glow.visible=night>0;
 // A celebration's flash (#83) also brightens the bunting toward its daytime colour and sets it waving at every zoom.
 const flutter=camera.zoom>=.45||glow>0,rate=glow>0?7:2.2,ms=performance.now(),now=ms/1000,flagTint=glow>0?brighten(tint,Math.min(1,glow)):tint;
 const swaying=growth.swayCount>0;
 for(const bd of ordered){const s=sprites.get(bd.id);if(!s)continue;s.sprite.tint=tint;
  let grow=1,up=true;const t0=born.get(bd.id);
  if(t0!==undefined){const u=(ms-t0)/lerp.ms;
   if(u>=SETTLE_END){born.delete(bd.id);landed.delete(bd.id);}
   else{grow=settle(u);up=false;if(u>=LAND_AT&&!landed.has(bd.id)){landed.add(bd.id);landing(bd);}}
   s.sprite.scale.y=Math.max(.05,grow);s.sprite.y=s.by+s.h*(1-s.sprite.scale.y);}
  if(swaying&&bd.kind==='tree'){const a=growth.lean(bd.id,ms);if(a||s.sprite.skew.x){s.sprite.skew.x=a;s.sprite.x=s.bx-Math.sin(a)*s.h;}}
  if(s.flag){s.flag.visible=up;s.flag.tint=flagTint;const f=flutter?((now*rate+bd.id*.37)|0)%2:0;if(s.flag.texture!==s.flags![f])s.flag.texture=s.flags![f];}
  if(s.lit)s.lit.alpha=up?Math.max(night,glow):0;}
}
const SCENE=[0xfdfaf3,0xf7f2e6],hexs=(n:number)=>'#'+n.toString(16).padStart(6,'0');
const mul=(a:number,b:number)=>{const m=(s:number)=>Math.round(((a>>s)&255)*((b>>s)&255)/255);return m(16)<<16|m(8)<<8|m(0);};
let sceneTint=-1;
function paintSky(){if(sceneTint===tint)return;sceneTint=tint;$('#scene').style.background=`radial-gradient(ellipse at 52% 53%,${hexs(mul(SCENE[0],tint))} 0,${hexs(mul(SCENE[1],mix(tint,0xffffff,.1)))} 75%)`;}

// Street names (#81) sit on the road surface and only appear when zoomed in close. Rebuilt when the roads or a rename change.
let streetPaint={key:'',texts:[] as Text[]};
const STREET_FONT=['Source Han Serif SC','Noto Serif SC','Songti SC','Hiragino Mincho ProN','serif'];
function paintStreetNames(force=false){
 const show=camera.zoom>=NAME_ZOOM;streetLayer.visible=show;if(!show)return;
 const key=`${cityVersion}|${sim.streets.map(p=>p.at+p.axis+p.name).join(',')}`;
 if(!force&&key===streetPaint.key)return;
 for(const t of streetPaint.texts)t.destroy();streetLayer.removeChildren();streetPaint={key,texts:[]};
 const map=streetsOf(city,sim.streets),style={fontFamily:STREET_FONT,fontSize:13,fill:INK,align:'center' as const,fontWeight:'500' as const};
 for(const s of map.list){
  const mid=s.axis==='x'?(s.y0+s.y1+1)/2:(s.x0+s.x1+1)/2, len=(s.axis==='x'?s.x1-s.x0:s.y1-s.y0)+1;
  const angle=s.axis==='x'?Math.atan2(16,32):Math.atan2(-16,32);
  const spots:number[]=[];
  if(len<8)spots.push((s.axis==='x'?s.x0+s.x1:s.y0+s.y1)/2);
  else for(let t=4;t<len-1;t+=12)spots.push((s.axis==='x'?s.x0:s.y0)+t);
  for(const a of spots){
   const p=s.axis==='x'?iso(a+.5,mid):iso(mid,a+.5);
   const t=new Text({text:s.name,style});t.anchor.set(.5,.5);t.position.set(p.x,p.y);t.rotation=angle;t.alpha=.55;
   streetLayer.addChild(t);streetPaint.texts.push(t);
  }
 }
}
function render(){paintSky();infoLayer.alpha=1;objects.alpha=layer==='none'?1:layer==='traffic'?.6:.35;world.position.set(camera.x,camera.y);world.scale.set(camera.zoom);paintGround();paintStreetNames();updateObjects();paintFestive();paintHover();updateHud();}
// How lively today's festival is (#82), recomputed once per festival day and city change.
let liveKey='',liveNow=0;
function festLive(){const on=festivalOn(sim.day);if(!on)return 0;const k=`${sim.day}|${cityVersion}|${fundingOf(sim).festival}`;if(k!==liveKey){liveKey=k;liveNow=liveliness(city,sim,on.fest.id).live;}return liveNow;}
function paintFestive(){festive.update({city,day:sim.day,traces:sim.traces,bounds:visibleBounds(),version:cityVersion,live:festLive(),zoom:camera.zoom});festive.ground.alpha=festive.air.alpha=objects.alpha;}
function screenWorld(x:number,y:number){return {x:(x-camera.x)/camera.zoom,y:(y-camera.y)/camera.zoom};}
function cell(x:number,y:number){const p=screenWorld(x,y),q=uniso(p.x,p.y);return {x:Math.floor(q.x),y:Math.floor(q.y)};}
const clampCell=(p:Point)=>clampTo(city,p);
function hitBuilding(x:number,y:number){const p=screenWorld(x,y);for(let i=ordered.length-1;i>=0;i--){const b=ordered[i],o=iso(b.x,b.y),lx=p.x-o.x,ly=p.y-o.y;
 if(b.kind==='tree'){if(Math.abs(lx)<24&&ly>-55&&ly<20)return b;continue;}
 if(b.kind==='decor'){if(Math.abs(lx)<30&&ly>-30&&ly<32)return b;continue;}
 const h=heightOf(b),w=b.w,d=b.d;
 const poly=[iso(0,0,h),iso(w,0,h),iso(w,0),iso(w,d),iso(0,d),iso(0,d,h)];let inside=false;
 for(let j=0,k=poly.length-1;j<poly.length;k=j++){const a=poly[j],v=poly[k];if((a.y>ly)!==(v.y>ly)&&lx<(v.x-a.x)*(ly-a.y)/(v.y-a.y)+a.x)inside=!inside;}
 if(inside)return b;
 }return undefined;}
// --- Tools -----------------------------------------------------------------
const roadPlan=(a:Point,b:Point)=>planRoad(city,sim.money,a,b,roadLevel);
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
function act(e:Edit){const r=edit(e);if(!r.ok&&r.msg)status(r.msg);playSound(r);if(r.ok&&e.t==='service'&&isLandmark(e.kind))party('small');if(r.ok&&e.t==='tree'&&e.decor===undefined&&!reducedMotion.matches){const t=city.at(e.p.x,e.p.y);if(t?.kind==='tree')growth.plant(t.id,performance.now());}if(r.ok){hideBuildingCard();selectedId=null;}return r;}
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
 // Edits made with act() are announced here. Buying land is the one of them that is not undoable; the other non-undoable
 // edits (rename, event, tutorial, …) announce themselves or stay silent.
 if(!UNDOABLE.has(e.t)&&e.t!=='expand')return;
 if(o.kind==='confirmed'){if(r.msg)status(r.msg);if(!p.ok)playSound(r);}
 else if(p.ok)fail(`没有成功：${r.msg??'那里在这之前已经变了。'}`);
}
const LAYER_LEGEND:Partial<Record<Layer,{low:string;high:string;note:string}>>={
 age:{low:'老人多',high:'儿童多',note:'年龄结构'},
 wealth:{low:'拮据',high:'宽裕',note:'人均积蓄'},
 health:{low:'欠佳',high:'健康',note:'住宅健康度 · 医疗、公园、污染与噪音'},
};
function setLayer(next:Layer,announce=false){layer=next;document.querySelectorAll<HTMLElement>('.info-btn').forEach(b=>{const on=b.dataset.info===`layer:${next}`;b.classList.toggle('active',on);if(b.hasAttribute('aria-pressed'))b.setAttribute('aria-pressed',String(on));});
 const leg=LAYER_LEGEND[next]??{low:'低',high:'高',note:next==='none'?'':BAD_HIGH.has(next)?'偏高更差':'偏高更好'};
 $('#layer-legend-low').textContent=leg.low;
 $('#layer-legend-high').textContent=leg.high;
 $('#layer-legend-note').textContent=leg.note;
 $('#layer-legend-name').textContent=LAYERS.find(([k])=>k===next)?.[1]??'';$('#layer-legend').hidden=next==='none';
 if(announce&&next!=='none'){const name=LAYERS.find(([k])=>k===next)?.[1]??next;status(`信息图层：${name}`);}
 // Invalidate chunk info paint cache.
 for(const c of chunks){c.infoOf=null;}render();
}
// #78: the 标准 / 大型 switch shows one size of facility tiles (landmarks under both). Switching it carries the selection over
// to the same service's other size; selecting a facility of the other size flips the switch.
let serviceSize:'small'|'large'='small';
const facilityGroup=(k:Facility)=>isCulture(k)?'culture':isClean(k)?'energy':'services';
const largeFacilitiesAvailable=()=>LARGE_KINDS.some(k=>canUse(sim,k))||FREIGHT_KINDS.some(k=>canUse(sim,k));
function paintFacilityGroups(){
 const group=facilityGroup(serviceKind);
 $<HTMLElement>('.svc-size').hidden=group!=='services'||!largeFacilitiesAvailable();
 document.querySelectorAll<HTMLButtonElement>('[data-facility-group]').forEach(b=>{const on=b.dataset.facilityGroup===group;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
 document.querySelectorAll<HTMLButtonElement>('[data-size]').forEach(b=>{const on=b.dataset.size===serviceSize;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
 document.querySelectorAll<HTMLButtonElement>('#services [data-service]').forEach(b=>{
  const k=b.dataset.service as Facility,on=k===serviceKind;
  b.hidden=facilityGroup(k)!==group||(group==='services'&&!isLandmark(k)&&((isLarge(k)||isFreight(k)||isPassenger(k))!==(serviceSize==='large')));
  b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));
 });
}
function selectSize(z:'small'|'large'){
 serviceSize=z;
 const base=serviceOf(serviceKind)??(serviceKind==='library'&&z==='large'?'school':undefined);
 if(base)selectService(z==='large'?largeOf(base):base);
 else if((isFreight(serviceKind)||isPassenger(serviceKind))&&z==='small')selectService('utility');
 else paintFacilityGroups();
}
function selectService(k:Facility){
 serviceKind=k;
 const base=serviceOf(k);
 if(isLarge(k)||isFreight(k)||isPassenger(k))serviceSize='large';
 else if(base)serviceSize='small';
 paintFacilityGroups();
 $('#tool-hint').textContent=isLandmark(k)?`${LANDMARKS[k].desc} · 3×3 · 临街 · 每城一座 · 抬高周边 ${LANDMARKS[k].reach} 格的地价和满意度 · ¥${LANDMARKS[k].cost.toLocaleString('zh-CN')}`:isPassenger(k)?passengerHint(k):isFreight(k)?freightHint(k):facilityHint(k,serviceBudget(sim,base??(k==='nursery'||k==='library'?'school':isCulture(k)?'park':'utility')),!!sim.free);
 if(tool==='service'){setLayer(k==='library'?'library':k==='highschool'?'highschool':isCulture(k)?'happiness':isFreight(k)?'traffic':base&&base!=='utility'?base:'none');updateServicePreview();}
 paintHover();
}
function selectDensity(z:Zone){resZone=z;document.querySelectorAll<HTMLButtonElement>('[data-density]').forEach(b=>{const on=Number(b.dataset.density)===z;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
 const [,n,,d]=DENSITIES.find(([k])=>k===z)!;$('#tool-hint').textContent=`${n} · ${d}`;paintHover();}
function selectIndustry(z:Zone){indZone=z;document.querySelectorAll<HTMLButtonElement>('[data-industry]').forEach(b=>{const on=Number(b.dataset.industry)===z;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
 const [,n,,d]=INDUSTRIES.find(([k])=>k===z)!;$('#tool-hint').textContent=`${n} · ${d}`;paintHover();}
// The 道路 tool lays one of three road levels (#57); dragging over a road of another level rebuilds it, paying only the difference.
function selectGreen(v:number){green=v;document.querySelectorAll<HTMLButtonElement>('[data-green]').forEach(b=>{const on=Number(b.dataset.green)===v;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
 const [,n,,d]=GREENS.find(([k])=>k===v)!;$('#tool-hint').textContent=`${n} · ${d}`;paintHover();}
function selectRoadLevel(l:RoadLevel){roadLevel=l;document.querySelectorAll<HTMLButtonElement>('[data-road-level]').forEach(b=>{const on=Number(b.dataset.roadLevel)===l;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
 const r=ROAD_LEVELS[l];$('#tool-hint').textContent=`${r.name} · ${r.desc} · ¥${r.cost}/格 · 拖过已有道路可升级或降级，只收差价`;paintHover();}
document.querySelectorAll<HTMLButtonElement>('[data-road-level]').forEach(b=>b.onclick=()=>{sound.click();selectRoadLevel(Number(b.dataset.roadLevel) as RoadLevel);if(tool!=='road')selectTool('road');});
// 公交 (#57). 建站: click a roadside tile. 线路: click stops in order (again to take one out), then 开通 / 保存.
function selectTransitMode(m:TransitMode){transitMode=m;if(m!=='line'&&m!=='ferry'){draft=null;draftP=null;}else if(m==='ferry'&&draft?.mode!=='ferry'){draft=null;draftP=null;}document.querySelectorAll<HTMLButtonElement>('[data-transit]').forEach(b=>{const on=b.dataset.transit===m;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
 const open=canUse(sim,'bus'),tramOpen=canUse(sim,'tram');$('#tool-hint').textContent=!open?`公交在居民达到 ${MILESTONES[unlockLevel('bus')].pop} 人（小镇）时解锁`:TRAM_MODES.includes(m)&&!tramOpen?`路面电车在居民达到 ${MILESTONES[unlockLevel('tram')].pop} 人（街区）时解锁`:m==='ferry'&&!canUse(sim,'ferry')?`渡轮在居民达到 ${MILESTONES[unlockLevel('ferry')].pop} 人（河港）时解锁`:m==='ferry'?'依次点击客运码头连成渡轮线路，再点「开通」 · 水路相连即可，无需桥梁':m==='track'?'在街道或大道上拖动，铺电车轨道 · 不另占地，小路太窄铺不了 · 拖过已有的轨道可以拆掉':m==='tramstop'?'点击铺了轨道的路边一格空地建电车站 · 电车每趟载 120 人，不怕堵车':m==='stop'?'点击路边的一格空地建公交站 · 住在站点 4 格路程内的居民可以步行去坐车':m==='lane'?'在大道上拖动，画出公交专用道 · 公交走这里不堵车，小汽车容量减半 · 拖过已有的专用道可以撤掉':'依次点击公交站、电车站或客运码头连成线路（一条线只走一种车），再点一次可去掉；选好后点「开通」';renderLines();paintHover();}
function setDraft(d:Draft|null){draft=d;draftP=d&&d.stops.length>=2?draftPlan(city,d,sim.lines,sim.nextLine,sim.budget,sim.tracks):null;renderLines();paintHover();}
let linesHtml='';
function renderLines(){const html=lineListHtml(sim.lines,analysis?.transit.plan??null,analysis?.transit.riders??null);if(html!==linesHtml){linesHtml=html;$('#line-list').innerHTML=html;}
 $('#line-draft').hidden=!draft;$('#line-draft-text').textContent=draftText(draft,draftP);$('#line-save').textContent=draft?.id?'保存':'开通';$<HTMLButtonElement>('#line-save').disabled=!draftP?.ok;}
function transitClick(c:Point,sx:number,sy:number){
 if(transitMode==='stop'){act({t:'stop',p:c});return;}
 if(transitMode==='tramstop'){act({t:'stop',p:c,mode:'tram'});return;}
 const b=[hitBuilding(sx,sy),city.at(c.x,c.y)].find(o=>o?.kind==='stop'||o?.kind==='tramstop'||o?.kind==='pier');
 if(!b){status('点击公交站、电车站或客运码头把它加入线路。');return;}
 // A line is one mode (#108 step 2): its first stop decides; a stop of the other kind is refused, gently.
 const mode=b.kind==='pier'?'ferry':b.kind==='tramstop'?'tram':'bus',cur=draft?.stops.length?(draft.mode??'bus'):transitMode==='ferry'?'ferry':null;
 if(cur!==null&&cur!==mode){status('一条线路只能连接同一种站点；渡轮请连接客运码头。');return;}
 if(!canUse(sim,mode)){status(`${mode==='ferry'?'渡轮':mode==='tram'?'电车':'公交'}线路在居民达到 ${MILESTONES[unlockLevel(mode)].pop} 人时解锁。`);return;}
 const next=toggleStop(draft,b.id);if(!draft?.id){if(mode!=='bus')next.mode=mode;else delete next.mode;}
 setDraft(next);
}
function paintTransitHover(tile:(x:number,y:number,c:number,a?:number)=>void){
 if(draftP?.ok)for(const i of draftP.path)tile(i%city.size,(i/city.size)|0,draftLine(draft!,sim.lines,sim.nextLine).color,.55);
 if(draft)for(const id of draft.stops){const b=city.buildings.get(id);if(b)tile(b.x,b.y,0x2f7a62,.7);}
 if(!hover)return;
 const auster=!sim.free&&sim.austerity.active;
 if(transitMode==='stop'){const tag=stopCostTag(city,sim,hover);tile(hover.x,hover.y,tag.bad?0xdf9696:0x82b5a1,.55);showCostTag(tag);return;}
 if(transitMode==='tramstop'){const tag=tramStopCostTag(city,sim,hover);tile(hover.x,hover.y,tag.bad?0xdf9696:0x6fb8ab,.55);showCostTag(tag);return;}
 if(transitMode==='track'){const a=drag?clampCell(drag.start):hover,b=drag?clampCell(drag.end):hover,p=trackPlan(city,sim.tracks,a,b),S=city.size;
  for(const q of p.path){const i=q.y*S+q.x;tile(q.x,q.y,!isTrackRoad(city.roads[i])?0xc9c3b8:p.off?0xe5a6a2:0x2f8f83,.5);}
  showCostTag(auster?{text:'财政紧缩中：暂停新建设施（请先扭亏转正或还款）',bad:true}:trackCostTag(p,sim.money));return;}
 if(transitMode==='lane'){const a=drag?clampCell(drag.start):hover,b=drag?clampCell(drag.end):hover,p=lanePlan(city,sim.lanes,a,b),S=city.size;
  for(const q of p.path){const i=q.y*S+q.x;tile(q.x,q.y,city.roads[i]!==LANE_LEVEL?0xc9c3b8:p.off?0xe5a6a2:0xd9876a,.55);}
  showCostTag(auster?{text:'财政紧缩中：暂停新建设施（请先扭亏转正或还款）',bad:true}:laneCostTag(p,sim.money));return;}
 const o=city.at(hover.x,hover.y),st=o?.kind==='stop'||o?.kind==='tramstop'||o?.kind==='pier';if(st)tile(o!.x,o!.y,0xfff8ea,.75);
 showCostTag(st?{text:draft?.stops.includes(o!.id)?'再点一次：从线路中去掉':o!.kind==='pier'?'点击：加入渡轮线路':o!.kind==='tramstop'?'点击：加入电车线路':'点击：加入线路',bad:false}:null);
}
document.querySelectorAll<HTMLButtonElement>('[data-transit]').forEach(b=>b.onclick=()=>{sound.click();selectTransitMode(b.dataset.transit as TransitMode);if(tool!=='transit')selectTool('transit');});
$('#line-save').onclick=()=>{if(!draft)return;const r=act({t:'line',line:draftLine(draft,sim.lines,sim.nextLine)});if(r.ok){if(r.msg)status(r.msg);setDraft(null);changed();}};
$('#line-cancel').onclick=()=>setDraft(null);
$('#line-list').onclick=e=>{const t=(e.target as Element).closest<HTMLElement>('[data-line-edit],[data-line-del],[data-line-veh]');if(!t)return;sound.click();
 if(t.dataset.lineVeh){const r=act({t:'vehicles',id:Number(t.dataset.lineVeh),n:Number(t.dataset.n)});if(r.ok&&r.msg)status(r.msg);if(r.ok)changed();return;}
 if(t.dataset.lineDel){const r=act({t:'unline',id:Number(t.dataset.lineDel)});if(r.ok&&r.msg)status(r.msg);if(draft?.id===Number(t.dataset.lineDel))setDraft(null);changed();return;}
 const l=sim.lines.find(x=>x.id===Number(t.dataset.lineEdit));if(!l)return;transitMode='line';selectTransitMode('line');setDraft({id:l.id,stops:[...l.stops],...(l.mode?{mode:l.mode}:{})});};
document.querySelectorAll<HTMLButtonElement>('[data-industry]').forEach(b=>b.onclick=()=>{sound.click();selectIndustry(Number(b.dataset.industry) as Zone);if(tool!=='zoneI')selectTool('zoneI');});
document.querySelectorAll<HTMLButtonElement>('[data-green]').forEach(b=>b.onclick=()=>{sound.click();selectGreen(Number(b.dataset.green));if(tool!=='tree')selectTool('tree');});
document.querySelectorAll<HTMLButtonElement>('[data-density]').forEach(b=>b.onclick=()=>{sound.click();selectDensity(Number(b.dataset.density) as Zone);if(tool!=='zoneR')selectTool('zoneR');});
document.querySelectorAll<HTMLButtonElement>('[data-size]').forEach(b=>b.onclick=()=>{sound.click();selectSize(b.dataset.size as 'small'|'large');});
document.querySelectorAll<HTMLButtonElement>('[data-facility-group]').forEach(b=>b.onclick=()=>{
 const group=b.dataset.facilityGroup;if(group===facilityGroup(serviceKind))return;sound.click();
 selectService(group==='culture'?CULTURE_KINDS[0]:group==='energy'?CLEAN_KINDS[0]:serviceSize==='large'?largeOf('utility'):'utility');
});
document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>b.onclick=()=>{sound.click();selectService(b.dataset.service as Facility);if(tool!=='service')selectTool('service');});
document.querySelectorAll<HTMLInputElement>('[data-tax]').forEach(i=>i.oninput=()=>{edit({t:'taxes',taxes:{...sim.taxes,[i.dataset.tax as 'r'|'c'|'i']:Number(i.value)}});updateHud();});
document.querySelectorAll<HTMLInputElement>('[data-budget]').forEach(i=>i.oninput=()=>{edit({t:'budget',kind:i.dataset.budget as ServiceKind,budget:Number(i.value)/100});updateHud();});
document.querySelectorAll<HTMLSelectElement>('[data-funding]').forEach(i=>i.onchange=()=>{sound.click();act({t:'funding',key:i.dataset.funding as FundingKey,tier:i.value as Funding[FundingKey]});updateHud();});
$('#open-services').onclick=()=>{sound.click();closeDrawers();openServices(city,sim,analysis);};
$('#open-ledger').onclick=()=>{sound.click();closeDrawers();openLedger(city,sim,analysis);};
$('#open-treasury').onclick=()=>{sound.click();closeDrawers();openLedger(city,sim,analysis);focusTreasury();};
let drag:{start:Point;end:Point}|null=null,picked:Building|undefined;
function showCostTag(tag:{text:string;bad:boolean}|null){const el=$('#cost-tag');if(!tag){el.hidden=true;return;}el.hidden=false;el.textContent=tag.text;el.classList.toggle('bad',tag.bad);el.style.left=`${pointer.x+18}px`;el.style.top=`${pointer.y+18}px`;}
// Recomputed only when the hovered cell (or tool / map / budget) changes. The preview is the coverage the simulation will have
// once the facility stands: same load-scaled function, with the planned site's reach and capacity (servicePreview). The current
// coverage and road distances it compares against are cached per map version, so a hover costs one coverage pass; only chunks
// whose cells change (now or on the previous cell) repaint their info layer.
let previewBase:{key:string;dist:Uint8Array;cur:Float32Array}|null=null;
function updateServicePreview(){
 const kind=serviceKind==='library'?'library':serviceKind==='highschool'?'highschool':serviceOf(serviceKind);
 if(tool!=='service'||!hover||!kind||kind==='utility'){clearServicePreview();return;}
 const bgt=serviceBudget(sim,kind==='highschool'||kind==='library'?'school':kind);
 const key=`${serviceKind}:${hover.x},${hover.y}:${cityVersion}:${bgt}`;if(key===previewKey)return;previewKey=key;
 const bk=`${serviceKind}:${cityVersion}:${bgt}`;
 if(previewBase?.key!==bk){const dist=previewBase&&previewBase.key.endsWith(`:${cityVersion}:${bgt}`)?previewBase.dist:roadDistance(city);previewBase={key:bk,dist,cur:kind==='library'?libraryLayer(city,bgt):effectiveCoverage(city,kind,bgt,dist).cov};}
 const m=servicePreview(city,serviceKind,bgt,previewBase.dist,hover,previewBase.cur);
 const gain=new Float32Array(m.cov.length);for(const i of m.gain)gain[i]=1;
 coveragePreview={kind:m.kind,cov:m.cov,gain};
 const touched=new Set<number>(),S=city.size;for(const i of m.changed)touched.add(((((i/S)|0)/CHUNK)|0)*chunkN+(((i%S)/CHUNK)|0));
 repaintInfoChunks(new Set([...previewChunks,...touched]));previewChunks=touched;
}
function clearServicePreview(){if(!coveragePreview&&!previewChunks.size)return;coveragePreview=null;previewKey='';repaintInfoChunks(previewChunks);previewChunks=new Set();}
function repaintInfoChunks(ids:Set<number>){for(const k of ids){const c=chunks[k];if(!c)continue;if(c.info.visible)paintInfo(c);else c.infoOf=null;}}
function paintHover(){overlay.clear();overlay.alpha=1;let tag:{text:string;bad:boolean}|null=null;
 if(expandView){paintExpand();return;}
 if(!hover){showCostTag(null);if(tool==='service')clearServicePreview();return;}
 const auster=!sim.free&&sim.austerity.active;
 const tile=(x:number,y:number,c:number,a=.5)=>{const pts=[iso(x,y),iso(x+1,y),iso(x+1,y+1),iso(x,y+1)];overlay.poly(pts.flatMap(t=>[t.x,t.y])).fill({color:c,alpha:a}).stroke({color:INK,width:1,alpha:.35});};
 if(tool==='road'){const a=drag?drag.start:hover,b=drag?drag.end:hover,plan=roadPlan(a,b);tag=roadCostTag(city,sim.money,a,b,roadLevel,auster);for(const p of plan.path)tile(p.x,p.y,plan.blocked||plan.cost>sim.money?0xdf9696:0x9e98d6,.55);showCostTag(tag);return;}
 const z=zoneFor(tool);
 if(z||tool==='erase'){
  if(tool==='erase'&&!drag&&picked){const b=picked;tag=eraseCostTag(city,hover,hover,b);for(let y=b.y;y<b.y+b.d;y++)for(let x=b.x;x<b.x+b.w;x++)tile(x,y,0xe5a6a2,.6);showCostTag(tag);return;}
  const a=drag?clampCell(drag.start):hover,b=drag?clampCell(drag.end):hover,r=rect(a,b);
  tag=z?zoneCostTag(city,a,b,z,auster):eraseCostTag(city,a,b);
  for(let y=r.y0;y<=r.y1;y++)for(let x=r.x0;x<=r.x1;x++)tile(x,y,z?ZONE_COLOR[z]:0xe5a6a2,.45);showCostTag(tag);return;
 }
 // The coverage layer under a facility is itself green/red, so the footprint gets a light fill and a haloed outline to stand out.
 if(tool==='service'){const spot=serviceSpot(hover),ok=spot.ok,{x,y}=hover,{w,d}=spot;tag=serviceCostTag(city,sim,serviceKind,hover);
  const pts=[iso(x,y),iso(x+w,y),iso(x+w,y+d),iso(x,y+d)].flatMap(t=>[t.x,t.y]);
  overlay.poly(pts).fill({color:ok?0xfff8ea:0xd9534f,alpha:ok?.6:.55}).stroke({color:0xffffff,width:6,alpha:.95,join:'round'});
  overlay.poly(pts).stroke({color:ok?0x2f7a62:0xb53a36,width:2.5,alpha:1,join:'round'});
  updateServicePreview();showCostTag(tag);return;}
 if(tool==='transit'){paintTransitHover(tile);return;}
 if(tool==='tree'){const ok=city.canPlace(hover.x,hover.y,1,1);tag=treeCostTag(city,sim.money,hover,green<0?undefined:green,auster);tile(hover.x,hover.y,ok?0x82b5a1:0xdf9696,.55);showCostTag(tag);return;}
 showCostTag(null);
}
// --- Map expansion (#58) ---------------------------------------------------------
// A view over the 浏览 tool: blocks for sale are outlined in green; hovering one shows its price and what it holds, a click buys it.
const blockAt=(p:Point|null)=>p&&city.inside(p.x,p.y)?city.blockOf(p.x,p.y):-1;
function expandTag(k:number){const left=expandLeft(city,sim.milestone),price=expandPrice(city),info=blockInfo(city,k);
 const what=`水面 ${Math.round(info.water*100)}%${info.roads?` · 已有道路 ${info.roads} 格`:''}`;
 if(left<=0)return {text:`${what} · 没有扩张名额（下个里程碑发放）`,bad:true};
 return {text:`买下 ${yuan(price)} · ${what} · 名额 ${left}`,bad:price>sim.money};}
function paintExpand(){
 const B=city.blocks,h=blockAt(hover);
 for(let k=0;k<B*B;k++){if(!canExpand(city,k))continue;const x0=(k%B)*BLOCK,y0=Math.floor(k/B)*BLOCK,x1=Math.min(city.size,x0+BLOCK),y1=Math.min(city.size,y0+BLOCK);
  const pts=[iso(x0,y0),iso(x1,y0),iso(x1,y1),iso(x0,y1)].flatMap(t=>[t.x,t.y]);
  overlay.poly(pts).fill({color:0x82b5a1,alpha:k===h?.35:.12}).stroke({color:0x2f7a62,width:k===h?4:2,alpha:.9,join:'round'});}
 showCostTag(h>=0&&canExpand(city,h)?expandTag(h):h>=0&&!city.open[h]?{text:'只能买和已开放区域相邻的地块',bad:true}:null);
}
function expandText(){const left=expandLeft(city,sim.milestone),all=city.blocks**2,n=openCount(city);
 return n>=all?'整张地图都已开放。':`已开放 ${n} / ${all} 块 · 扩张名额 ${left} · 下一块 ${yuan(expandPrice(city))}`;}
function setExpandView(on:boolean){if(on&&tool!=='select')selectTool('select');expandView=on;$('#expand-bar').hidden=!on;refreshExpand();closeDrawers();paintHover();updateGuide();
 if(on)status(openCount(city)>=city.blocks**2?'整张地图都已开放。':'扩张：点击绿色框里的地块买下它。Esc 或「完成」退出。');}
function refreshExpand(){const t=expandRule(sim)||expandText();$('#expand-note').textContent=`地图扩张：${t}`;if(expandView)$('#expand-text').textContent=`扩张 · ${t}`;}
async function expandClick(c:Point){const k=blockAt(c);if(k<0)return;
 if(!canExpand(city,k)){status(city.open[k]?'这块地已经开放了。':'只能买和已开放区域相邻的地块。');return;}
 const tag=expandTag(k);if(tag.bad&&expandLeft(city,sim.milestone)<=0){status('扩张名额用完了：下一个人口里程碑会发新的名额。');return;}
 if(await askChoice('买下这块地？',`${BLOCK}×${BLOCK} 格 · ${tag.text}。买下后可以在上面建造，不能退回。`,[['cancel','取消',true],['ok','买下']])!=='ok')return;
 act({t:'expand',block:k});changed();refreshExpand();paintHover();}
$('#expand-open').onclick=()=>setExpandView(true);
$('#expand-done').onclick=()=>setExpandView(false);
function selectTool(t:Tool){
 if(t!=='select'&&expandView){expandView=false;$('#expand-bar').hidden=true;}
 if(tool==='service'&&t!=='service'){clearServicePreview();setLayer(layerBeforeService);}
 if(t==='service'&&tool!=='service')layerBeforeService=layer;
 if(tool==='transit'&&t!=='transit'){draft=null;draftP=null;setLayer(layerBeforeTransit);}
 if(t==='transit'&&tool!=='transit'){layerBeforeTransit=layer;setLayer('transit');}
 tool=t;document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>{const active=b.dataset.tool===t;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
 $('#tool-name').textContent=TOOL_INFO[t].label;$('#tool-hint').textContent=TOOL_INFO[t].hint;$('#services').hidden=t!=='service';$('#densities').hidden=t!=='zoneR';$('#industries').hidden=t!=='zoneI';$('#roadlevels').hidden=t!=='road';$('#greens').hidden=t!=='tree';$('#transit').hidden=t!=='transit';
 if(t==='service')selectService(serviceKind);if(t==='zoneR')selectDensity(resZone);else if(t==='zoneI')selectIndustry(indZone);else if(t!=='select')hideBuildingCard();if(t==='road')selectRoadLevel(roadLevel);if(t==='tree')selectGreen(green);if(t==='transit')selectTransitMode(transitMode);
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
function mapChanged(){cityVersion++;markChanges();if(tool==='service')refreshUnlocks();render();}
const changed=mapChanged;
let down:{x:number;y:number;cx:number;cy:number;pan:boolean;button:number}|null=null,space=false,spaceDragged=false,moved=false;
app.canvas.addEventListener('contextmenu',e=>e.preventDefault());
app.canvas.addEventListener('pointerdown',e=>{if(e.button>2)return;if(space)spaceDragged=true;const pan=space||e.button!==0||tool==='select'||photoOn();down={x:e.clientX,y:e.clientY,cx:camera.x,cy:camera.y,pan,button:e.button};moved=false;app.canvas.setPointerCapture(e.pointerId);
 if(!pan&&(tool==='road'||tool==='erase'||zoneFor(tool)||(tool==='transit'&&(transitMode==='lane'||transitMode==='track')))){const c=cell(e.clientX,e.clientY);drag={start:c,end:c};paintHover();}});
function hideBuildingCard(){$('#building-card').hidden=true;selectedId=null;selectedLot=null;selectedStreet=null;}
function showBuildingCard(b:Building){selectedId=b.id;selectedLot=null;selectedStreet=null;const r=inspectBuilding(city,sim,analysis,b);$('#card-body').innerHTML=formatBuildingCard(r);const card=$('#building-card');card.hidden=false;placeBuildingCard();}
// The guide card shares the top-left corner; while it is open the building card sits right below it instead of on top.
function placeBuildingCard(){const card=$('#building-card'),g=$('#guide');if(card.hidden)return;if(g.hidden||innerWidth<=760){card.style.top='';card.style.maxHeight='';return;}
 const top=Math.round(g.getBoundingClientRect().bottom+12);card.style.top=`${top}px`;card.style.maxHeight=`${Math.max(160,innerHeight-top-140)}px`;}
// An empty zoned tile: why it is (not) growing (#28). False when the tile is not an empty zoned lot.
function showLotCard(x:number,y:number){const r=inspectLot(city,sim,analysis,x,y);if(!r)return false;selectedId=null;selectedStreet=null;selectedLot={x,y};
 $('#card-body').innerHTML=`<div class="panel-title">${r.title}<small>${x}, ${y}</small></div><div class="eyebrow">${r.ok?'可以生长':'为什么不生长'}</div><ul class="reasons${r.ok?' ok':''}">${r.reasons.map(t=>`<li>${t}</li>`).join('')}</ul>`;
 $('#building-card').hidden=false;placeBuildingCard();return true;}
const STREET_KIND:{[k:number]:string}={1:'街道',2:'小路',3:'大道'};
function showStreetCard(x:number,y:number){
 const map=streetsOf(city,sim.streets),s=streetAt(map,x,y,city.size);if(!s)return false;
 selectedId=null;selectedLot=null;selectedStreet={at:s.anchor,axis:s.axis};
 const keep=document.activeElement?.id==='street-name'?($('#street-name') as HTMLInputElement).value:null;
 const hint=s.renamed?`自动生成的名字是「${s.auto}」。留空可恢复。`:'改过的名字会记进存档；留空则恢复自动生成的名字。';
 $('#card-body').innerHTML=`<div class="panel-title">${s.name}<small>${STREET_KIND[s.level]??'道路'}</small></div><label class="row city-name-row">街名 <input id="street-name" type="text" maxlength="16" value="${(keep??s.name).replace(/"/g,'&quot;')}" autocomplete="off" spellcheck="false"></label><p class="note">${hint}</p>`;
 const input=$('#street-name') as HTMLInputElement;
 input.addEventListener('change',()=>{const r=edit({t:'street',at:s.anchor,axis:s.axis,name:input.value});if(r.msg)status(r.msg);saves.autoSave();paintStreetNames(true);showStreetCard(x,y);});
 $('#building-card').hidden=false;placeBuildingCard();return true;
}
function refreshBuildingCard(){if(selectedStreet){if(document.activeElement?.id==='street-name')return;const n=city.size,s=selectedStreet;if(!showStreetCard(s.at%n,(s.at/n)|0))hideBuildingCard();return;}if(selectedLot){if(!showLotCard(selectedLot.x,selectedLot.y)){const b=city.buildings.get(city.cells[selectedLot.y*city.size+selectedLot.x]);if(b)showBuildingCard(b);else hideBuildingCard();}return;}if(selectedId==null)return;const b=city.buildings.get(selectedId);if(!b){hideBuildingCard();return;}showBuildingCard(b);}
$('#card-close').onclick=()=>hideBuildingCard();
app.canvas.addEventListener('pointermove',e=>{pointer={x:e.clientX,y:e.clientY};if(down){const dx=e.clientX-down.x,dy=e.clientY-down.y;if(Math.hypot(dx,dy)>5)moved=true;if(down.pan){camera.x=down.cx+dx;camera.y=down.cy+dy;render();}}
 hover=cell(e.clientX,e.clientY);if(drag)drag.end=hover;picked=tool==='erase'?hitBuilding(e.clientX,e.clientY):undefined;paintHover();});
app.canvas.addEventListener('pointerup',e=>{if(!down)return;const pan=down.pan,button=down.button;down=null;
 // Only a plain left click opens the building card; right / middle drags just pan.
 if(pan){if(photoOn())return;if(expandView&&!moved&&button===0&&!space){void expandClick(cell(e.clientX,e.clientY));return;}
  if(tool==='select'&&!moved&&button===0&&!space){const b=hitBuilding(e.clientX,e.clientY);if(b)showBuildingCard(b);else{const c=cell(e.clientX,e.clientY);if(!(c.x>=0&&c.y>=0&&c.x<city.size&&c.y<city.size&&(showLotCard(c.x,c.y)||showStreetCard(c.x,c.y))))hideBuildingCard();}}return;}
 const c=cell(e.clientX,e.clientY),d=drag;drag=null;
 if(tool==='road'&&d)act({t:'road',a:clampCell(d.start),b:clampCell(c),level:roadLevel});
 else if(zoneFor(tool)&&d)act({t:'zone',a:d.start,b:c,z:zoneFor(tool)!});
 else if(tool==='erase'&&d){const b=!moved?hitBuilding(e.clientX,e.clientY):undefined,clear:Edit={t:'clear',a:d.start,b:c};
  // Removing the last road to the map edge silently stops all moving in (#53), so that one demolition asks first.
  if(!b&&clearCutsOutside(city,d.start,c))void askChoice('拆掉最后一个城外出入口？','这是最后一段通到地图边缘的道路。拆掉后没人能从城外搬进来，住宅会停止增长。',[['cancel','保留',true],['ok','仍然拆除']]).then(v=>{if(v==='ok'){act(clear);changed();}});
  else act(b?{t:'erase',id:b.id}:clear);}
 else if(tool==='tree'&&!moved)act(green<0?{t:'tree',p:c}:{t:'tree',p:c,decor:green});
 else if(tool==='service'&&!moved)act({t:'service',kind:serviceKind,p:c});
 else if(tool==='transit'&&transitMode==='lane'&&d)act({t:'lane',a:clampCell(d.start),b:clampCell(c)});
 else if(tool==='transit'&&transitMode==='track'&&d)act({t:'track',a:clampCell(d.start),b:clampCell(c)});
 else if(tool==='transit'&&!moved)transitClick(c,e.clientX,e.clientY);
 changed();showCostTag(null);});
app.canvas.addEventListener('pointercancel',()=>{down=null;drag=null;showCostTag(null);});app.canvas.addEventListener('pointerleave',()=>{if(!down){hover=null;paintHover();showCostTag(null);}});
function zoom(value:number,x=innerWidth/2,y=innerHeight/2){camera=zoomAt(camera,{x,y},Math.max(.3,Math.min(2.5,value)));render();}
app.canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(camera.zoom*Math.exp(-e.deltaY*.0012),e.clientX,e.clientY);},{passive:false});
function toggleGrid(){grid=!grid;const b=$('#grid');b.textContent=grid?'▦ 隐藏网格':'▦ 网格';b.setAttribute('aria-pressed',String(grid));paintGround();}
$('#grid').onclick=toggleGrid;
function home(){const z=Math.min(.82,Math.max(.35,(innerWidth-80)/1250));camera={x:innerWidth*.51,y:innerHeight*.50-city.size*16*z,zoom:z};render();}
$('#reset').onclick=home;

// No separate pause button: clicking the running speed pauses, and that button shows ⏸ until it is clicked again to resume.
function setSpeed(s:number){speed=s;if(s)lastSpeed=s;link.speed(s);updateGuide();document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>{const n=Number(b.dataset.speed),on=n===s,paused=!s&&n===lastSpeed;b.classList.toggle('active',on);b.classList.toggle('paused',paused);b.setAttribute('aria-pressed',String(on));b.textContent=paused?'⏸':SPEED_GLYPH[n];b.setAttribute('aria-label',paused?`已暂停 · 点击或按空格以${SPEED_LABEL[n]}继续`:on?`${SPEED_LABEL[n]} · 再点或按空格暂停`:SPEED_LABEL[n]);b.title=b.getAttribute('aria-label')!;});}
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>b.onclick=()=>{const n=Number(b.dataset.speed);setSpeed(n===speed?0:n);});
function replaceCity(next:City,nextSim:SimState){celeb.cancel();growth.clear();landed.clear();albumDue=[];glow=0;$('#banner-skip').hidden=true;if(expandView){expandView=false;$('#expand-bar').hidden=true;}foodLowDays=0;activeHint=null;city=next;sim=nextSim;analysis=null;focus=null;cursor.clear();selectedLot=null;coveragePreview=null;previewKey='';previewChunks=new Set();born.clear();selectedId=null;hideBuildingCard();lerp.fromPop=sim.pop;lerp.fromMoney=sim.money;vehicles.clear();ambience.reset();for(const s of sprites.values()){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();}sprites.clear();cache.clear();for(const t of streetPaint.texts)t.destroy();streetLayer.removeChildren();streetPaint={key:'',texts:[]};season=seasonOf(sim.day);
 loadWorker();setSpeed(speed);resetChunks();cityVersion++;refreshUnlocks();home();eventDeferred=null;eventAnnounced=null;if(eventDlg.open)eventDlg.close();closeWishes();if(industryDialog().open)industryDialog().close();if(serviceDialog().open)serviceDialog().close();if(peopleDialog().open)peopleDialog().close();syncSoftEvent(true);}
// The stress-test city is not kept (no id); leaving it opens 我的城市.
$('#stress').onclick=async()=>{if(stress){stress=false;$('#stress').textContent='载入密集测试城';return openCities();}
 if(!(await switchCity(()=>{const c=createDemo(true);playCity(c,freshSim(c),null);})))return;
 stress=true;$('#stress').textContent='离开密集测试城';status('已载入密集测试城：256×256，模拟照常在后台线程运行。不会保存。');};
const newId=()=>globalThis.crypto?.randomUUID?.()??`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,10)}`;
const DEMO_NAME='银杏街区';
// Play a city under an id (a new one unless it came from the list) and save it at once, so it shows in 我的城市.
function playCity(c:City,s:SimState,id:string|null=newId()){replaceCity(c,s);cityId=id;if(id)saves.autoSave();}
// A saved city; returns a note for the status line when an old save got its free road out of town (#53).
function playSave(g:SaveGame,id?:string){const {city:c,linked}=loadCity(g,MAP_SIZE);inDemo=g.sim.cityName===DEMO_NAME;playCity(c,g.sim,id);return linked?`为了让城外居民能搬进来，已免费修通 ${linked} 格道路到地图边缘。`:'';}
// The terrain preset picked in the new-city dialog; a fresh random seed every time (the seed is saved with the city).
const pickedPreset=()=>(document.querySelector<HTMLInputElement>('input[name="new-preset"]:checked')?.value??'plain') as Preset;
// The play mode picked in the new-city dialog (#84): 经营 (the usual city), 自由建造 or 挑战 (challengeui.ts).
// A free-build city starts as a usual one and takes the same one-way edit a converted city takes (edits.ts), so both are one rule.
// A challenge is its fixed map (challenges.ts), a fresh sim turned into its start, and no guide.
function newCity(guided:boolean,name:string){const mode=pickedMode();inDemo=false;
 if(mode==='challenge'){const id=pickedChallenge(),ch=challengeById(id)!,c=createChallenge(id,MAP_SIZE),s=freshSim(c);startChallenge(s,id);s.tutorial=-1;s.cityName=normalizeCityName(name||ch.name);playCity(c,s);selectTool('road');
  status(`「${s.cityName}」：挑战「${ch.name}」。${ch.goal}月份从今天算起，设置里看进度。`);return;}
 const c=createNew(MAP_SIZE,{preset:pickedPreset(),seed:(Math.random()*2**31)>>>0}),s=freshSim(c),free=mode==='free';s.tutorial=guided?0:-1;s.cityName=normalizeCityName(name);if(free)applyEdit(c,s,{t:'freeBuild'});playCity(c,s);selectTool(guided?'service':'road');if(guided)selectService('utility');status(`「${s.cityName}」：一片新的${PRESET_LABEL[c.land!.preset]}${free?'，自由建造：资金不限，整张地图都开放':''}。先在大道边建一座水电站，再拖出第一条街吧。`);}
function demoCity(name:string){const c=openDemo(),s=freshSim(c);s.cityName=normalizeCityName(name||DEMO_NAME);inDemo=true;playCity(c,s);status(`欢迎来到「${s.cityName}」。铺路、划区，看城市慢慢长大。`);}
const confirmDlg=$<HTMLDialogElement>('#confirm-dialog');
let confirmResolve:((choice:string)=>void)|null=null;
// A modal with the given choices ([value, label, primary?]); Esc answers 'cancel'. The first choice gets focus.
function askChoice(title:string,body:string,choices:[string,string,boolean?][]){return new Promise<string>(resolve=>{confirmResolve=resolve;$('#confirm-title').textContent=title;$('#confirm-body').textContent=body;
 const box=$('#confirm-choices');box.replaceChildren(...choices.map(([v,label,primary])=>{const b=document.createElement('button');b.className=primary?'btn primary':'btn';b.textContent=label;b.dataset.choice=v;b.onclick=()=>{confirmDlg.close();confirmResolve?.(v);confirmResolve=null;};return b;}));
 confirmDlg.showModal();});}
confirmDlg.addEventListener('cancel',()=>{confirmResolve?.('cancel');confirmResolve=null;});
// Leaving a city saves it first (saveBeforeSwitch in saving.ts); nothing is lost, so there is no "are you sure".
async function switchCity(go:()=>void){closeDrawers();if(!(await saveBeforeSwitch(saves,askChoice)))return false;go();return true;}
$('#guide-skip').onclick=()=>{if(sim.tutorial>=0&&sim.tutorial<TUTORIAL.length){edit({t:'tutorial',step:-1});updateGuide();status('已跳过引导。随时可以在顶栏「设置」里重新打开。');return;}if(activeHint){seenHints.add(activeHint.id);saveSeenHints();updateGuide();}};
$('#guide-go').onclick=()=>{const h=activeHint;if(!h)return;seenHints.add(h.id);saveSeenHints();const t=h.target;if(t.tool)selectTool(t.tool);if(t.service)selectService(t.service);if(t.layer&&t.layer!=='none'){clearServicePreview();setLayer(t.layer,true);}if(t.expand)setExpandView(true);if(t.spot)locate(t.spot,t.what);else status(`已打开：${t.what}`);updateGuide();};
$('#guide-again').onclick=()=>{if(sim.tutorial>=0)return;edit({t:'tutorial',step:0});updateGuide();status('新手引导已打开，已完成的步骤会自动跳过。');};
$('#hints-again').onclick=()=>{seenHints.clear();saveSeenHints();updateGuide();status('已重置城市提示：接下来遇到相关情况会重新提醒。');};
// Every load (city list, file) is migrated and checked first (savefile.ts); a damaged or too-new save is refused with its
// reason and the current city stays.
$('#export').onclick=async()=>{try{const d=await dumpWorker(),g=readSave(toStored(d.game)),name=saveFileName(g);
 const album=$<HTMLInputElement>('#export-album').checked&&cityId?await saveStore.getAlbum(cityId):undefined;
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([encodeSaveFile(g,album)],{type:'application/json'}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
 status(`已导出：${name}（${dateLabel(g.sim.day)}）${album?.length?`，带上了 ${album.length} 张相册照片`:''}。`);}catch(e){fail(`导出失败：${saveErrorText(e)}。`);}};
const importInput=$<HTMLInputElement>('#import-file');
$('#import').onclick=()=>{importInput.value='';importInput.click();};
importInput.onchange=async()=>{const file=importInput.files?.[0];if(!file)return;let g:SaveGame&{album?:AlbumPhoto[]};
 try{if(file.size>64e6)throw new SaveContentError('corrupt','文件过大');g=decodeSaveFile(await file.text());}catch(e){return fail(`导入失败：${saveErrorText(e)}。当前城市没有变化。`);}
 // An imported file becomes a new city in 我的城市; the current one is saved and stays in the list.
 const got=g;let note='';if(await switchCity(()=>{note=playSave(got);})){
  if(got.album?.length&&cityId)try{await saveStore.putAlbum(cityId,got.album);note+=`相册 ${got.album.length} 张也一起导入了。`;}catch(e){note+=`相册没导入：${saveErrorText(e)}。`;}
  status(`已导入「${got.sim.cityName}」：${dateLabel(got.sim.day)}，已加入「我的城市」。${note}`);}};
// Top-bar drawers: finance / settings. One open at a time.
const DRAWER_BTNS:Record<string,string>={finance:'hud-money',settings:'btn-settings'};
function closeDrawers(){for(const id of Object.keys(DRAWER_BTNS)){const d=$(`#drawer-${id}`);d.hidden=true;const b=$(`#${DRAWER_BTNS[id]}`);b.setAttribute('aria-pressed','false');}}
function openDrawer(id:string){const d=$(`#drawer-${id}`),was= !d.hidden;closeDrawers();if(was)return;d.hidden=false;$(`#${DRAWER_BTNS[id]}`).setAttribute('aria-pressed','true');}
document.querySelectorAll<HTMLButtonElement>('.info-btn').forEach(b=>{const [kind,arg]=(b.dataset.info??'').split(':');if(!kind)return b.classList.add('static');b.onclick=kind==='panel'?()=>{sound.click();if(arg==='service')openServices(city,sim,analysis);else if(arg==='people')openPeople(city,sim,analysis,{id:selectedId,street:selectedStreet});else openIndustry(industryInput());}:()=>{sound.click();clearServicePreview();setLayer(layer===arg?'none':arg as Layer,true);};});
$('.city-pop').onclick=e=>{if((e.target as Element).closest('#wish-btn'))return;sound.click();openPeople(city,sim,analysis,{id:selectedId,street:selectedStreet});};
$('#hud-money').onclick=()=>{sound.click();openDrawer('finance');};
$('#btn-settings').onclick=()=>{sound.click();openDrawer('settings');};
document.querySelectorAll('[data-close-drawer]').forEach(b=>(b as HTMLButtonElement).onclick=()=>closeDrawers());
document.addEventListener('pointerdown',e=>{const t=e.target as Node;if(!(t instanceof Element))return;if(t.closest('.drawer')||t.closest('[aria-controls^="drawer-"]')||t.closest('dialog'))return;closeDrawers();});
// Debug panel: ?debug on load, F3 toggles.
let debugMode=new URLSearchParams(location.search).has('debug');
function setDebug(on:boolean,announce=false){debugMode=on;$('#debug-panel').hidden=!on;if(announce)status(on?'已打开调试面板（F3 关闭）。':'已关闭调试面板。');}
setDebug(debugMode);
const dialog=$<HTMLDialogElement>('#help-dialog');$('#help').onclick=()=>dialog.showModal();$('#close-help').onclick=()=>dialog.close();
// The welcome dialog doubles as 我的城市: on a first visit it asks for a name (and cannot be dismissed, there is no city yet);
// from settings it lists every saved city to continue or delete, and starts new ones.
const welcome=$<HTMLDialogElement>('#welcome'),newName=$<HTMLInputElement>('#new-name');
const welcomed=()=>{localStorage.setItem('dreamcity.welcomed','1');sound.start();};
let cityList:CityMeta[]=[];
async function openCities(){
 try{cityList=(await saveStore.listCities())??[];}catch(e){cityList=[];fail(`读取城市列表失败：${saveErrorText(e)}。`);}
 renderCities();newName.value='';
 const first=!cityId;$('#welcome-close').hidden=first;$('#welcome-title').textContent=first?'欢迎来到梦城':'我的城市';$('#welcome-intro').hidden=!first;
 if(!welcome.open)welcome.showModal();if(!cityList.length)newName.focus();
}
function renderPersist(){const n=$('#persist-note');n.textContent=PERSIST_NOTE;n.hidden=persistState!=='denied';}
function renderCities(){
 renderPersist();
 $('#city-list-box').hidden=!cityList.length;
 $('#city-list').replaceChildren(...cityList.map(m=>{const li=document.createElement('li'),here=m.id===cityId;li.className=here?'slot current':'slot';li.dataset.city=m.id;
  const t=document.createElement('span'),n=document.createElement('b');n.textContent=m.name;t.append(n,cityLine(m,dateLabel));
  // A stamped challenge (#84): a small red seal with the months it took.
  if(m.chDone&&m.challenge){const st=document.createElement('span');st.className='stamp';st.textContent=`${challengeById(m.challenge)?.name??'挑战'} · ${m.chMonths??0} 个月`;st.title='挑战完成';t.append(st);}
  const go=document.createElement('button');go.className='btn-text';go.textContent=here?'当前':'继续';go.disabled=here;go.dataset.open=m.id;go.setAttribute('aria-label',here?`当前城市「${m.name}」`:`继续「${m.name}」`);go.onclick=()=>openCity(m);
  const del=document.createElement('button');del.className='btn-text';del.textContent='删除';del.disabled=here;del.setAttribute('aria-label',`删除「${m.name}」`);del.onclick=()=>removeCity(m);
  const alb=document.createElement('button');alb.className='btn-text';alb.textContent='相册';alb.dataset.album=m.id;alb.setAttribute('aria-label',`「${m.name}」的成长相册`);alb.onclick=()=>void openAlbum(m,here);
  li.append(t,alb,go,del);return li;}));
}
async function openCity(m:CityMeta){let g:SaveGame|undefined;
 try{g=await saveStore.getCity(m.id);}catch(e){return fail(`读取「${m.name}」失败：${saveErrorText(e)}。当前城市没有变化。`);}
 if(!g)return fail(`找不到「${m.name}」的存档。`);
 const got=g;leavingWelcome=true;welcome.close();welcomed();
 let note='';if(await switchCity(()=>{note=playSave(got,m.id);}))status(`欢迎回到「${got.sim.cityName}」：${dateLabel(got.sim.day)}。${note}`);
 else openCities();}
async function removeCity(m:CityMeta){
 if(await askChoice(`删除「${m.name}」？`,`${cityLine(m,dateLabel)}。删除后无法找回；想留底可以先继续它再「导出」。`,[['cancel','取消',true],['ok','删除']])!=='ok')return;
 try{await saveStore.deleteCity(m.id);status(`已删除「${m.name}」。`);}catch(e){fail(`删除失败：${saveErrorText(e)}。`);}
 await openCities();}
let leavingWelcome=false;
async function startNew(make:(name:string)=>void){const n=newName.value;leavingWelcome=true;welcome.close();welcomed();if(!(await switchCity(()=>make(n))))openCities();}
$('#start-guided').onclick=()=>startNew(n=>newCity(true,n));
$('#start-demo').onclick=()=>startNew(demoCity);
wireWelcome();
newName.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('#start-guided').click();}});
$('#welcome-close').onclick=()=>welcome.close();
// With no city yet the dialog stays: Esc is held back at keydown (Chrome lets a cancel event through without user activation),
// and a close that gets through anyway reopens it.
welcome.addEventListener('keydown',e=>{if(e.key==='Escape'&&!cityId)e.preventDefault();});
welcome.addEventListener('cancel',e=>{if(!cityId)e.preventDefault();});
welcome.addEventListener('close',()=>{if(!cityId&&!leavingWelcome)welcome.showModal();leavingWelcome=false;});
$('#cities').onclick=()=>{closeDrawers();openCities();};
// Free build (#84) from a usual city: one way, so it asks first. The worker applies the same edit and holds the rule.
$('#go-free').onclick=async()=>{if(sim.free)return;closeDrawers();
 if(await askChoice(`把「${sim.cityName}」改成自由建造？`,'资金不再限制，设施和高层全部解锁，整张地图都开放。居民、通勤和吃饭照旧，里程碑照常庆祝，只是不再发奖励。改了之后，不能再改回经营。',[['cancel','再想想',true],['ok','改成自由建造']])!=='ok')return;
 const r=edit({t:'freeBuild'});if(!r.ok)return fail(r.msg??'没能改成自由建造。');
 status(r.msg!);sound.milestone();refreshUnlocks();changed();};

// Soft city events (#31; #43 review). The pending event lives in sim.pendingEvent (saved with the city) and blocks new ones until
// answered. An event that arrives during play never opens a modal by itself (it would swallow clicks and shortcuts mid-drag): it
// is announced once in the status line and waits as 「✉ 城市小事待处理」 in the alerts bar until clicked. Loading or importing a
// city whose save has one pending opens it at once — the player just asked for that city. Esc (dialog cancel) means "later".
let eventAnnounced:string|null=null;
// Where an event happens (#82): the street its trace will go on, named in the dialog; after the choice the camera goes there.
function eventPlace(at:number){if(at<0)return null;const n=city.size,x=at%n,y=(at/n)|0,st=streetAt(streetsOf(city,sim.streets),x,y,n);return {x,y,name:st?.name??null};}
function showSoftEvent(id:string){
 const ev=softById(id);if(!ev||eventDlg.open)return;
 const place=eventPlace(sim.eventAt);
 $('#event-title').textContent=ev.title;$('#event-body').textContent=ev.body;$('#event-place').textContent=place?.name?`地点：${place.name}`:'';
 const box=$('#event-choices');box.innerHTML=ev.choices.map(c=>`<button type="button" class="btn" data-choice="${c.id}">${c.label}</button>`).join('');
 box.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach(b=>b.onclick=()=>{eventDeferred=null;eventDlg.close();const r=edit({t:'event',choice:b.dataset.choice!});
  const t=r.ok?sim.traces[sim.traces.length-1]:undefined,p=t?eventPlace(t.at):null;
  if(p)locate({x:p.x,y:p.y,w:1,d:1,tx:p.x,ty:p.y,tiles:1},p.name??ev.title);
  if(r.msg)status(r.msg);playSound(r);updateAlerts();});
 eventDlg.showModal();updateAlerts();
}
// open: called for a freshly loaded city (show its pending event); otherwise (snapshots, other dialogs closing) only announce.
function syncSoftEvent(open=false){
 const id=sim.pendingEvent;
 if(!id||!softById(id)){if(eventDlg.open)eventDlg.close();eventDeferred=null;eventAnnounced=null;return;}
 if(eventDlg.open||dialog.open||welcome.open||confirmDlg.open)return;
 if(open&&id!==eventDeferred){eventAnnounced=id;showSoftEvent(id);return;}
 if(id!==eventAnnounced){eventAnnounced=id;status(`城市小事「${softById(id)!.title}」：点右上角提醒栏「✧ 城市小事待处理」来处理。`);updateAlerts();}
}
function reopenSoftEvent(){eventDeferred=null;if(sim.pendingEvent)showSoftEvent(sim.pendingEvent);}

const nameInput=$('#city-name') as HTMLInputElement;
nameInput.addEventListener('change',()=>{const n=normalizeCityName(nameInput.value);nameInput.value=n===DEFAULT_CITY_NAME?'':n;if(n!==sim.cityName){const r=edit({t:'rename',name:n});if(r.msg)status(r.msg);saves.autoSave();}});
nameInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();nameInput.blur();}});

// Photo mode (#83, photoui.ts): the city pauses and tool overlays, markers and info layers step aside; the chosen time,
// season and weather are a look only. Leaving restores the light, the season of the sim date, the overlays and the speed.
let photoKeep:{speed:number;grid:boolean}|null=null;
wirePhoto({
 enter:()=>{photoKeep={speed,grid};setSpeed(0);closeDrawers();hideBuildingCard();closeWishes();if(grid)toggleGrid();overlay.visible=markers.visible=infoLayer.visible=false;},
 exit:()=>{const k=photoKeep!;photoKeep=null;ambience.release();overlay.visible=markers.visible=infoLayer.visible=true;if(seasonOf(sim.day)!==season){season=seasonOf(sim.day);changed();}if(k.grid)toggleGrid();setSpeed(k.speed);},
 pose:p=>{ambience.hold(p.time,p.weather);const s=p.season??seasonOf(sim.day);if(s!==season){season=s;changed();}},
 capture:async(f,scale)=>({image:app.renderer.extract.canvas({target:app.stage,frame:new Rectangle(f.x,f.y,f.w,f.h),resolution:scale}) as HTMLCanvasElement,bg:[mul(SCENE[0],tint),mul(SCENE[1],mix(tint,0xffffff,.1))]}),
 caption:()=>({name:sim.cityName,day:sim.day,pop:sim.pop}),status,fail});
$('#shot').onclick=()=>{sound.click();enterPhoto();};
// Growth album (#83, album.ts / albumui.ts): the fixed album camera (centre of the built-up area, ALBUM_ZOOM, today's season and
// light) rendered off screen in one go, then the player's own view is put back before the next frame is drawn.
let albumMs=0,albumShots=0;
function albumShot():{image:string;day:number;pop:number}|null{
 const t0=performance.now(),keep={...camera},vis=[overlay.visible,markers.visible,infoLayer.visible,celebLayer.visible,growthLayer.visible] as const;
 let x0=city.size,y0=city.size,x1=0,y1=0;for(const b of city.buildings.values()){x0=Math.min(x0,b.x);y0=Math.min(y0,b.y);x1=Math.max(x1,b.x+b.w);y1=Math.max(y1,b.y+b.d);}
 const c=x1>x0?{x:(x0+x1)/2,y:(y0+y1)/2}:{x:city.size/2,y:city.size/2},p=iso(c.x,c.y);
 try{
  camera={x:innerWidth/2-p.x*ALBUM_ZOOM,y:innerHeight/2-p.y*ALBUM_ZOOM,zoom:ALBUM_ZOOM};overlay.visible=markers.visible=infoLayer.visible=celebLayer.visible=growthLayer.visible=false;
  render();for(let i=0;i<60&&groundPending;i++)paintGround();
  const fw=Math.min(ALBUM_FRAME.w,innerWidth),fh=Math.round(fw*THUMB.h/THUMB.w),f=new Rectangle(Math.round((innerWidth-fw)/2),Math.round((innerHeight-fh)/2),fw,fh);
  const src=app.renderer.extract.canvas({target:app.stage,frame:f,resolution:THUMB.w/fw}) as HTMLCanvasElement;
  const cv=document.createElement('canvas');cv.width=THUMB.w;cv.height=THUMB.h;const g=cv.getContext('2d')!;
  g.fillStyle=hexs(mul(SCENE[1],tint));g.fillRect(0,0,THUMB.w,THUMB.h);g.drawImage(src,0,0,THUMB.w,THUMB.h);
  let q=.82,image=cv.toDataURL('image/jpeg',q);while(dataBytes(image)>PHOTO_MAX_BYTES&&q>.3){q-=.15;image=cv.toDataURL('image/jpeg',q);}
  return dataBytes(image)<=PHOTO_MAX_BYTES?{image,day:sim.day,pop:sim.pop}:null;
 }catch{return null;}
 finally{camera=keep;[overlay.visible,markers.visible,infoLayer.visible,celebLayer.visible,growthLayer.visible]=vis;render();albumMs=performance.now()-t0;albumShots++;}
}
function keepAlbumPhoto(id:string,level:number,name:string){
 const shot=albumShot();if(!shot)return;
 saveStore.addAlbumPhoto(id,{level,name,day:shot.day,pop:shot.pop,season,image:shot.image}).catch(e=>fail(`相册照片没存上：${saveErrorText(e)}。`));
}
wireAlbum({load:id=>saveStore.getAlbum(id),now:albumShot,status,fail});
// Audio can only start after a user gesture.
window.addEventListener('pointerdown',()=>sound.start(),{capture:true});
function toggleSound(){sound.start();sound.setMuted(!sound.muted);const b=$('#sound');b.classList.toggle('muted',sound.muted);b.setAttribute('aria-pressed',String(!sound.muted));status(sound.muted?'已静音。':'声音已打开。');showVolume();}
// Hide every HUD panel so the whole city shows; the toggle itself stays in the top-right corner.
function toggleUI(){const hide=!document.body.classList.contains('ui-hidden');if(hide){closeDrawers();hideBuildingCard();}document.body.classList.toggle('ui-hidden',hide);const b=$('#hide-ui');b.innerHTML=hide?ICON.eyeOff:ICON.eye;b.setAttribute('aria-pressed',String(hide));const t=hide?'显示界面 · H':'隐藏界面 · H';b.title=t;b.setAttribute('aria-label',t);}
$('#hide-ui').onclick=toggleUI;
$('#sound').onclick=toggleSound;$('#sound').classList.toggle('muted',sound.muted);$('#sound').setAttribute('aria-pressed',String(!sound.muted));
// Volume slider in settings (#76), saved on this machine beside the mute switch. Moving it while muted turns the sound back on.
const volumeIn=$<HTMLInputElement>('#volume');
function showVolume(){const pct=Math.round(sound.volume*100);volumeIn.value=String(pct);$('#volume-v').textContent=sound.muted?'静音':`${pct}%`;volumeIn.setAttribute('aria-valuetext',sound.muted?`静音（${pct}%）`:`${pct}%`);}
volumeIn.oninput=()=>{sound.start();sound.setVolume(Number(volumeIn.value)/100);if(sound.muted)toggleSound();showVolume();};
showVolume();
function setAlwaysDay(on:boolean){ambience.alwaysDay=on;localStorage.setItem('dreamcity.alwaysDay',on?'1':'0');const b=$('#daynight');b.textContent=on?'☀ 一直白天':'☾ 昼夜交替';b.setAttribute('aria-pressed',String(!on));}
$('#daynight').onclick=()=>setAlwaysDay(!ambience.alwaysDay);setAlwaysDay(localStorage.getItem('dreamcity.alwaysDay')==='1');
const dialogOpen=()=>albumDialog().open||dialog.open||welcome.open||confirmDlg.open||eventDlg.open||industryDialog().open||serviceDialog().open||peopleDialog().open||ledgerDialog().open;
eventDlg.addEventListener('cancel',()=>{eventDeferred=sim.pendingEvent;status('这件城市小事先放一放：点提醒栏「✧ 城市小事待处理」随时回来处理（处理前不会有新的小事）。');queueMicrotask(updateAlerts);});
// An event that arrived behind another dialog is announced once that one closes.
for(const d of [welcome,dialog,confirmDlg,industryDialog(),serviceDialog(),peopleDialog(),ledgerDialog()])d.addEventListener('close',()=>{syncSoftEvent();updateGuide();});
eventDlg.addEventListener('close',()=>updateGuide());
// The industry panel (#103 step 5): a link jumps to its commodity's supply layer (the freight cap to the traffic layer).
wireIndustry(l=>{clearServicePreview();setLayer(l as Layer,true);});
wireServices({onBudget:(kind,budget)=>{edit({t:'budget',kind,budget});updateHud();},onLayer:l=>{clearServicePreview();setLayer(l as Layer,true);},onLocate:(spot,l)=>{clearServicePreview();if(l)setLayer(l as Layer,true);locate(spot,'服务缺口');}});
wirePeople({onLayer:l=>{clearServicePreview();setLayer(l as Layer,true);},onLocate:(spot,what)=>{clearServicePreview();locate(spot,what);}});
const finishLoanEdit = (msg: string) => {
 status(msg);
 lerp.fromMoney = sim.money;
 updateHud();
 updateAlerts();
};
wireLedger({
 onBorrow: tier => {
  const r = act({ t: 'borrow', tier });
  if (r.ok) finishLoanEdit(`已借入${LOAN_TIERS[tier].label} ${yuan(LOAN_TIERS[tier].principal)}`);
 },
 onRepay: id => {
  const r = act({ t: 'repay', id });
  if (r.ok) finishLoanEdit(`已提前还清贷款 #${id}`);
 },
});
syncSoftEvent(true);
function locateWish(w:Wish,title:string){
 const n=city.size,x=w.at%n,y=(w.at/n)|0,b=w.ref?city.buildings.get(w.ref):undefined;
 const spot:Spot=b?{x:b.x,y:b.y,w:b.w,d:b.d,tx:b.x,ty:b.y,id:b.id,tiles:1}:{x,y,w:1,d:1,tx:x,ty:y,tiles:1};
 locate(spot,title);
}
const wishEdit=(e:Edit)=>{const r=edit(e);if(r.msg)(r.ok?status:fail)(r.msg);paintWishes(city,sim);};
wireWishes({locate:locateWish,accept:id=>wishEdit({t:'acceptWish',id}),decline:id=>wishEdit({t:'declineWish',id})});

window.addEventListener('keydown',e=>{if(isModifier(e)){panKeys.clear();space=false;}if(dialogOpen())return;
 // Typing in the city name (or any field) keeps every key: H, P, G, M, digits, space, WASD, Ctrl+Z all edit the text. Esc leaves the field.
 if(isTypingTarget(e.target as HTMLElement|null)){if(e.key==='Escape')(e.target as HTMLElement).blur();return;}
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undoLast();return;}if(e.key==='F3'){e.preventDefault();setDebug(!debugMode,true);return;}if(e.key==='Escape'){if(expandView){setExpandView(false);return;}if(!$('#building-card').hidden){hideBuildingCard();return;}if(Array.from(document.querySelectorAll('.drawer')).some(d=>!(d as HTMLElement).hidden)){closeDrawers();return;}selectTool('select');return;}if(e.ctrlKey||e.metaKey||e.altKey)return;if(!(e.target instanceof HTMLInputElement)&&panKeys.down(e))e.preventDefault();if(e.key.toLowerCase()==='m')toggleSound();if(e.key.toLowerCase()==='h'&&!e.repeat)toggleUI();if(e.code==='Space'){if(!e.repeat){space=true;spaceDragged=false;}e.preventDefault();}const k=e.key.toLowerCase();if(k==='g')toggleGrid();if(k==='p')setSpeed(speed?0:lastSpeed);const n=Number(e.key);if(n>=1&&n<=TOOLS.length)selectTool(TOOLS[n-1]);});
// HUD buttons clicked with the mouse give up focus, so a later shortcut key (Space, P, 1–8) doesn't light up the keyboard focus ring on them.
document.addEventListener('click',e=>{const b=(e.target as HTMLElement).closest?.('.topbar button,.info-rail button,.dock button');if(b instanceof HTMLElement&&e.detail>0)b.blur();});
// A tap of Space toggles pause; holding it while pressing the mouse pans instead.
window.addEventListener('keyup',e=>{if(isTypingTarget(e.target as HTMLElement|null)){space=false;panKeys.up(e);return;}if(isModifier(e))space=false;if(e.code==='Space'){if(space&&!spaceDragged&&!dialogOpen()){e.preventDefault();setSpeed(speed?0:lastSpeed);}space=false;}panKeys.up(e);});window.addEventListener('blur',()=>{space=false;panKeys.clear();down=null;drag=null;});
// A hidden tab gets no keyup either (and blur does not always fire first).
// Leaving the page (tab hidden, window closed, app quit) saves the city; hidden comes first, while the page can still finish.
document.addEventListener('visibilitychange',()=>{if(document.hidden){space=false;panKeys.clear();if(cityId)saves.autoSave();}});
let lastWidth=innerWidth,lastHeight=innerHeight;window.addEventListener('resize',()=>{camera.x+=(innerWidth-lastWidth)/2;camera.y+=(innerHeight-lastHeight)/2;lastWidth=innerWidth;lastHeight=innerHeight;render();});
// The simulation clock lives in the worker; each frame only animates, interpolates and reports.
if(E2E)app.ticker.maxFPS=30;
let frames:number[]=[];app.ticker.add(t=>{
 frames.push(t.elapsedMS);if(frames.length>300)frames.shift();
 if(frames.length%30===0){const avg=frames.reduce((a,b)=>a+b,0)/frames.length;$('#perf').textContent=`${Math.round(1000/avg)} FPS · ${ordered.length} 可见物件 · ${cache.size} 缓存纹理 · ${city.size}² 地图 · 模拟 ${workerStepMs.toFixed(0)} ms/天（后台线程）`;}
 const dt=Math.min(t.elapsedMS,100)/1000;
 panFromKeys(dt);
 vehicles.update(city,speed?analysis?.traffic??null:null,dt,[0,1,1.5,2][speed],analysis?.moves,analysis?.transit.plan,analysis?.freight);
 pedestrians.update(city,cityVersion,ambience.time,dt,speed>0,reducedMotion.matches);
 placeWalkers();
 celebrationFrame(dt);
 growth.frame(dt);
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
 festive.frame(dt,speed>0,night,{w:innerWidth,h:innerHeight},reducedMotion.matches);vehicles.crowd=festive.festival?.4+.6*festLive():0;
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

Object.defineProperty(window,'dreamcity',{get:()=>({buildings:city.buildings.size,visible:ordered.length,textures:cache.size,camera:{...camera},frames:[...frames],mapSize:city.size,stress,tool,cars:vehicles.count,vans:vehicles.vans,trucks:vehicles.trucks,buses:vehicles.buses,ferries:vehicles.ferries,trains:vehicles.trains,trams:vehicles.trams,pathStats:vehicles.pathStats,sim:{...sim},
 pedestrians:Object.freeze({child:lifeWalkers().filter(w=>w.kind==='child').length,elder:lifeWalkers().filter(w=>w.kind==='elder').length,adult:lifeWalkers().filter(w=>w.kind==='adult').length}),
 pedestrianSpots:pedestrians.walkers.map(w=>Object.freeze({kind:w.kind,x:w.x,y:w.y})),
 counts:counts(city),chunks:{total:chunks.length,visible:chunks.filter(c=>c.lod.some(v=>v.g.visible)).length,pending:groundPending,builds:chunkBuilds,lastMs:chunkMs},worker:{stepMs:workerStepMs,applyMs,snapshots,sentSeq:ledger.sentSeq,inFlight:ledger.inFlight},
 festival:festivalOn(sim.day)?.fest.id??null,festive:{pieces:festive.pieces,marks:festive.marks,bursts:festive.bursts,sparks:festive.sparkCount,crowd:vehicles.crowd,reduced:reducedMotion.matches,chip:$('#fest').textContent},
 growth:{rising:born.size,puffs:growth.puffCount,flashes:growth.flashCount,sways:growth.swayCount,landings:growth.landings,flashed:growth.flashed,swayed:growth.swayed,maxLean:+growth.maxLean.toFixed(3),skipped:growth.skipped},celebration:{active:celeb.active,size:celeb.size,phase:celeb.phase,moving:celeb.moving,count:celeb.count,skipped:celeb.skipped,bursts:celeb.bursts,sparks:celeb.sparkCount,confetti:celeb.confettiCount,glow,flags:glow>0?[...sprites.values()].filter(s=>s.flag?.visible).length:0,albumDue:albumDue.length,still:stillWhy},photo:photoState(),album:{...albumState(),shots:albumShots,ms:albumMs},season,time:ambience.time,night,tint,weather:ambience.weather,weatherMix:{...ambience.mix},muted:sound.muted,volume:sound.volume,persist:persistState,lit:[...sprites.values()].filter(s=>s.lit).length,
 panKeys:panKeys.size,
 // Test hooks for acceptance checks: jump the visual clock or force a season repaint.
 ...(E2E?{setDayMs:(ms:readonly number[])=>link.setDayMs(ms)}:{}),
 setTime:(t:number)=>{ambience.clock=Math.floor(ambience.clock/DAY_SECONDS)*DAY_SECONDS+t*DAY_SECONDS;},setDay:(d:number)=>{edit({t:'day',day:d});season=seasonOf(d);changed();},setWeather:(w:Weather|null)=>{ambience.forced=w;},undo:undoLast,undoDepth:()=>ledger.depth,
 // Centre the camera on a tile at a zoom (benchmarks).
 // Take an album picture now without storing it (perf checks): its size in bytes and the time it took.
 party:(size:CelebSize)=>{party(size);return celeb.active;},
 // Growth touches on demand (perf / harness): the first n visible buildings rise again, and up to `trees` visible trees sway. Picture only.
 regrow:(n:number,trees=0)=>{if(reducedMotion.matches)return 0;const now=performance.now();let k=0,t=0;for(const b of ordered){if(k<n&&b.kind!=='tree'){born.set(b.id,now);landed.delete(b.id);k++;}else if(t<trees&&b.kind==='tree'){growth.plant(b.id,now);t++;}}return k+t;},
 albumNow:()=>{const r=albumShot();return {bytes:r?dataBytes(r.image):0,ms:albumMs};},
 // Send an edit as a front end would (#84 checks): main thread and worker each judge it with applyEdit, like any tool's edit.
 act:(e:Edit)=>{const r=act(e);changed();refreshUnlocks();return r;},
 queueEvent:(id:string)=>edit({t:'queueEvent',id}),setMilestone:(level:number)=>{edit({t:'milestone',level});refreshUnlocks();},
 look:(x:number,y:number,zoom:number)=>{const p=iso(x,y);camera={x:innerWidth/2-p.x*zoom,y:innerHeight/2-p.y*zoom,zoom};render();},
 // Browser regression tests (#11): where a tile's centre is on screen, what is on a tile, and which buildings exist — read-only, the tests still act through the real UI.
 screenOf:(x:number,y:number)=>{const p=iso(x+.5,y+.5);return {x:camera.x+p.x*camera.zoom,y:camera.y+p.y*camera.zoom};},
 tile:(x:number,y:number)=>{const b=city.at(x,y);return {road:city.road(x,y),level:city.level(x,y),zone:city.zones[y*city.size+x],building:city.cells[y*city.size+x],kind:b?.kind,variant:b?.variant,water:city.water(x,y),open:city.isOpen(x,y),...(b&&housesPeople(ZONE_OF[b.kind])?{wealth:wealthTierOf(b),savings:analysis?.econ?.homes.get(b.id)?.savings??city.savingsOf(b.id)}:{})};},
 land:()=>({preset:city.land?.preset??null,water:city.terrain.reduce((a,v)=>a+v,0),open:[...city.open],expandView}),
 hints:()=>({active:activeHint?.id??null,seen:[...seenHints],inDemo,foodLowDays}),
 list:()=>[...city.buildings.values()].map(b=>({id:b.id,x:b.x,y:b.y,w:b.w,d:b.d,kind:b.kind,...(housesPeople(ZONE_OF[b.kind])?{wealth:wealthTierOf(b)}:{})}))})});
loadWorker();resetChunks();setSpeed(1);refreshUnlocks();home();selectTool('select');setLayer('none');
// Start: carry old saves over once, then go straight back to the most recent city. A first visit asks for a name. Someone who
// already played without any saved city keeps the demo shown, now kept as a city of its own; a city that will not load opens
// the list with the reason.
(async()=>{let list:CityMeta[]=[];
 try{list=await migrateLegacy(saveStore,newId);}catch(e){fail(`读取城市列表失败：${saveErrorText(e)}。`);}
 if(!localStorage.getItem('dreamcity.welcomed'))return openCities();
 const last=list[0];
 if(!last){cityId=newId();edit({t:'rename',name:DEMO_NAME});saves.autoSave();return;}
 try{const g=await saveStore.getCity(last.id);if(g){const note=playSave(g,last.id);return status(`欢迎回到「${g.sim.cityName}」：${dateLabel(g.sim.day)}。${note}`);}}
 catch(e){fail(`读取「${last.name}」失败：${saveErrorText(e)}。`);}
 openCities();})();
