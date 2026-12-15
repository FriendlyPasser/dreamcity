import { zh, LOCALE, lang, paren, ENUM, LANG_TAG } from './i18n';
import { cityShown } from './goals';
import { syncDistrictCard } from './districtui';
import { districtAtScreen } from './districts';
import { Application, Container, Graphics, Rectangle } from 'pixi.js';
import { boundPixiCaches } from './graphicspool';
import { AutoBuildUI } from './autobuildui';
import { project, unproject, rotateCamera, screenL, type Camera, type Facing } from './camera';
import { City, WATER, TERRACE1, surfaceElev, iso as defaultIso, ZONE_OF, housesPeople, yuan, type Building, type Point, type Zone } from './core';
import { ArtCache, mix } from './art';
import { newState, openDemo, census, computeDemand, dateLabel, DAY_MS, seedRawSupplies, isOnDemandLayer, serviceBudget, type SimState, type AnalysisView as Analysis } from './sim';
import { applyEdit, facilityInfo, type Edit, type EditResult, type Facility } from './edits';
import { isLandmark, landmarkIn } from './landmarks';
import { universityIn } from './university';
import { airportIn } from './airport';
import { isLarge } from './large';
import { GARBAGE, isWaste } from './garbage';
import { paintIncidentMarkers } from './incidentmarkers';
import { isPassenger } from './tourism';
import { isFreight } from './freight';
import type { UndoEntry } from './confirm';
import { settledBuildingCard, rawDeliveryRows, incidentRows, clearCutsOutside } from './inspect';
import { streetsOf, streetAt } from './names';
import { wireIndustry, industryDialog } from './industryui';
import { wireServices, serviceDialog } from './serviceui';
import { wirePeople, peopleDialog } from './peopleui';
import { WorkAccessOverlay } from './workaccessui';
import { wireLedger, ledgerDialog } from './ledgerui';
import { LOAN_TIERS } from './loans';
import { canInstall } from './installments';
import { fundingOf } from './funding';
import { wirePhoto, enterPhoto, photoOn, photoState } from './photoui';
import { wireAlbum, albumDialog, albumState, renderAlbumImage, encodeAlbumImage } from './albumui';
import { Celebration, builtBox, wholeCity, type Size as CelebSize } from './celebrate';
import { Growth } from './growth';import { recordAppearances } from './appearance';
import { ALBUM_FRAME, dataBytes } from './album'; import { TimelapseClock, encodeTimelapseFrame } from './timelapse';
import type { Snapshot } from './simhost';
import { SimLink } from './simlink';
import { METRO_TOOLS, UndergroundView } from './metroui';
import { GroundChunks, paintUnderground, type CoveragePreview } from './ground';
import { Hud } from './hud';
import { ToolsUI } from './toolsui';
import { Scene, SCENE, hexs, mul, type Shown } from './scene';
import { CityUI } from './cityui';
import { shouldAutoResumeOnAutoBuild, shouldAutoResumeOnEdit } from './firstbuild';
import { store as saveStore, saveErrorText, type CityMeta } from './save';
import { persistOnce, type PersistState } from './persist';
import { SaveManager, migrateLegacy, saveText, type Dump, type SaveReport } from './saving';
import { inspectLot, centerOn, type Spot } from './blockers';
import { Vehicles } from './vehicles';
import { Pedestrians } from './pedestrians';
import { type RoadLevel } from './roads';
import { seasonOf, clockLabel, DAY_SECONDS, SEASON_LABEL, WEATHER_LABEL, type Season, type Weather } from './seasons';
import { Ambience } from './ambience';
import { LayerFade } from './transitions';
import { Festive } from './festive';
import { festivalOn, festivalSummary, liveliness } from './festivals';
import { Input, bindCelebrationInput, cell as pickCell } from './input';
import { FollowCam, hitFollow } from './followcam';import { CameraMotion } from './cameramotion';import { captureCity, CityMotion } from './citymotion';
import { Sound } from './audio';
import { wireSoundControls } from './soundui';
import { MILESTONES, UNLOCK_LABEL, counts, canUse, levelFor, unlockLevel, type Milestone } from './progress';
import './style.css';
import { TOOLS, ICON, zoneFor as zoneForTool, type Tool, type Layer } from './tools';
import { wealthTierOf } from './wealth';
import { mountShell } from './shell';
import { challengeById } from './challenges';
import { paintLocks, paintChallengeNote } from './challengeui';
import { type Draft, type TransitMode } from './transitui';
import type { LinePlan } from './transit'; import { easeCard, popFrom, readCard, trackPointer } from './motion';
import { startView } from './terrain'; import { paperLayer } from './paper'; import { hazeLayer } from './haze'; import { scenarioCenter } from './scenarios'; import { paintScenario, scenarioDialog } from './scenarioui';
let resZone:Zone=1,indZone:Zone=3,roadLevel:RoadLevel=1;
// The 树木 tool's option (#78): -1 a street tree, else a DECORS index.
let green=-1;
// 公交 tool (#57): building stops or drawing a line; the line being drawn and its plan on today's map.
const underground=new UndergroundView();
const TRAM_MODES:TransitMode[]=['tramstop','track'];
let transitMode:TransitMode='stop',draft:Draft|null=null,draftP:LinePlan|null=null,layerBeforeTransit:Layer='none';
let payInParts=false;
const zoneFor=(t:Tool)=>zoneForTool(t,resZone,indZone);
// The HTML shell (top bar, drawers, dock, dialogs) is built in shell.ts; everything below wires behaviour onto its ids.
mountShell();
const sound=new Sound();
const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
// 桌面版 CSP 禁止 new Function / eval：那时 Pixi 需要 pixi.js/unsafe-eval 兼容模块，且必须在渲染器初始化前加载（#44）。
// 只在 eval 真被禁止时加载：兼容路径更慢（Pixi 文档注明有性能代价），能用 eval 的浏览器保留 Pixi 生成的代码。
const evalAllowed=(()=>{try{return new Function('return true')()===true;}catch{return false;}})();
if(!evalAllowed)await import('pixi.js/unsafe-eval');
// ?e2e (browser regression runs, e2e/fixtures.ts): no canvas MSAA. CI renders WebGL in software, where antialiasing every frame
// is the main cost and makes each page step take seconds; the tests check state, not pixels.
const E2E=new URLSearchParams(location.search).has('e2e');
const app=new Application();await app.init({resizeTo:window,backgroundAlpha:0,antialias:!E2E,resolution:E2E?1:Math.min(devicePixelRatio,2),autoDensity:true});
boundPixiCaches(app.renderer);
$('#scene').appendChild(app.canvas);const motion=new CameraMotion($('#scene'));
// Cars sit between ground and buildings: buildings never stand on roads, so only shadows (correctly) fall over them.
// Lamp light pools sit on the ground untinted, so they glow when the scene darkens; fx (birds, leaves, cloud shadows) floats above the city; sky (rain, snow) is in screen space.
// Ground, lamp pools and info layers are cached per 32×32 chunk.
const world=new Container(),groundLayer=new Container(),waterFxLayer=new Graphics(),shadowLayer=new Graphics(),lampLayer=new Container(),infoLayer=new Container(),trashBags=new Graphics(),undergroundLayer=new Graphics(),metroTrains=new Graphics(),cars=new Graphics(),trainLayer=new Graphics(),objects=new Container(),streetLayer=new Container(),shoppingSigns=new Container(),fx=new Graphics(),overlayLayer=new Container(),overlay=new Graphics(),markerLayer=new Container(),markers=new Graphics(),workMarkers=new Graphics(),sky=new Graphics();world.addChild(groundLayer,waterFxLayer,shadowLayer,lampLayer,infoLayer,undergroundLayer,trashBags,cars,streetLayer,shoppingSigns,objects,trainLayer,metroTrains,fx,overlayLayer,markerLayer);overlayLayer.addChild(overlay);markerLayer.addChild(markers,workMarkers);
const vehicles=new Vehicles(cars,trainLayer,metroTrains,()=>albumBusy?undefined:{...camera,width:innerWidth,height:innerHeight}),ambience=new Ambience(fx,sky,E2E?8:.25);app.stage.addChild(world,sky);
let occlusionTraffic:(Analysis['traffic']&{transitPlan?:Analysis['transit']['plan']})|null=null;
const pedestrians=new Pedestrians(),follow=new FollowCam($('#follow-card'),$('#tool-context-head'));
// Festivals (#82): stalls and people on the ground under the buildings, lanterns and bunting over them, their
// night glow untinted (like lamp pools), fireworks in screen space under the rain.
const festive=new Festive(app.renderer,E2E?{resolution:1,antialias:false}:undefined);world.addChildAt(festive.ground,world.getChildIndex(objects));world.addChildAt(festive.air,world.getChildIndex(objects)+1);world.addChildAt(festive.glow,world.getChildIndex(festive.air)+1);app.stage.addChildAt(festive.sky,app.stage.getChildIndex(sky));
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
// Celebrations (#83, celebrate.ts): fireworks and confetti in screen space over everything, under the HUD.
const celebLayer=new Graphics(),celeb=new Celebration(celebLayer),paper=paperLayer(),haze=hazeLayer();app.stage.addChild(celebLayer,haze.sprite,paper.sprite);let glow=0;
// Growth touches (#83 part 5, growth.ts): dust and sign flashes in world space just above the buildings. Off with reduced motion.
const growthLayer=new Graphics(),growth=new Growth(growthLayer);world.addChildAt(growthLayer,world.getChildIndex(objects)+1);
const incidentMarkers=new Graphics();markerLayer.addChild(incidentMarkers);
const landed=new Set<number>(),cityMotion=new CityMotion();
reducedMotion.addEventListener('change',()=>{if(reducedMotion.matches){growth.clear();born.clear();landed.clear();const to=cityMotion.finish();if(to)season=to;layerFade.scale=0;layerFade.update(0);scene.updateObjects();finishCamera('finish');}});
const cache=new ArtCache(app,E2E?{resolution:1,antialias:false}:undefined);
const facadeOf=()=>sim.facade===1;
// expandView: the map-expansion view (#58) is open over the 浏览 tool.
let expandView=false;
let city=openDemo(),sim:SimState=freshSim(city),tool:Tool='select',grid=false,hover:Point|null=null,speed=1,lastSpeed=1,awaitFirstBuild=false,stress=false;
let serviceKind:Facility='utility',layer:Layer='none',analysis:Analysis|null=null,layerBeforeService:Layer='none';
const layerFade=new LayerFade<Layer>('none',l=>l==='none'?1:l==='workAccess'?.7:l==='traffic'?.6:.45);
let coveragePreview:CoveragePreview=null,previewKey='',previewChunks=new Set<number>(),selectedId:number|null=null,selectedStreet:{at:number,axis:'x'|'y'}|null=null;
let pointer:{x:number;y:number}={x:0,y:0},aiming=false,albumBusy=false,annualView=false;

let camera:Camera={x:innerWidth*.5,y:innerHeight*.52-city.size*16,zoom:1};
const iso=(x:number,y:number,z?:number)=>project(camera.facing)(x,y,z);
const uniso=(x:number,y:number)=>unproject(x,y,camera.facing);
// by/h: the sprite's resting y and texture height, for the grow-in animation.

const sprites=new Map<number,Shown>();let ordered:Building[]=[];
let season:Season=seasonOf(0),tint=0xffffff,night=0;
function freshSim(c:City){const s=newState(7),k=census(c,s);s.demand=computeDemand(k,s.taxes,s.happiness);s.pop=k.pop;s.jobs=k.jobs;s.milestone=levelFor(s.pop);seedRawSupplies(c,s);return s;}
// --- Simulation worker --------------------------------------------------------
// The worker owns the authoritative city and steps it on a fixed tick. Edits apply here at once (prediction) and are sent along;
// the worker answers each with its own result (EditAck, see confirm.ts), which decides the status line and the undo history.
// Snapshots older than the last edit we sent are stale, so only their events (sounds, milestones) are used; snapshots and acks
// from before the latest load belong to the previous city and are dropped.
document.documentElement.lang=LANG_TAG;document.title=zh('梦城 Dreamcity · 慢慢建一座城');
const worker=new Worker(new URL('./sim.worker.ts',import.meta.url),{type:'module',name:lang});
let autoBuild:ReturnType<typeof AutoBuildUI>;
const link=new SimLink(worker,{ack:a=>toolsUI.onAck(autoBuild.ack(a)),snapshot:onSnapshot,layer:()=>{groundChunks.invalidateInfo();groundChunks.paintGround();}}),ledger=link.ledger;
if(E2E)link.setDayMs([Infinity,500,80,20]);
function edit(e:Edit,undoing?:UndoEntry):EditResult{const before=captureCity(city),r=applyEdit(city,sim,e);if(r.ok)cityMotion.note(before,city,e,performance.now(),reducedMotion.matches,born);link.send(e,r,undoing);if(shouldAutoResumeOnEdit({waiting:awaitFirstBuild,speed,lastSpeed},e.t,r.ok))cityUI.setSpeed(1);if(cityId)saves.saveSoon();return r;}
function loadWorker(){autoBuild?.stop();link.load(city,sim);}
// Saves take the worker's authoritative state (every edit sent before the request applied or refused), not the mirror.
// cityId: the city being played, its id in 我的城市; null before one is chosen (first visit) and for the stress-test city.
let cityId:string|null=null;
function dumpWorker():Promise<Dump>{const gen=ledger.loadSeq,cid=cityId;return link.dump().then(d=>({gen,city:cid,game:{city:d.city,sim:d.sim,savedAt:Date.now()}}));}
// After the first save that committed, ask the browser to keep our storage (persist.ts); a refusal only shows in 我的城市.
const persist=persistOnce();let persistState:PersistState|null=null;
const askKeep=()=>void persist().then(p=>{persistState=p;cityUI.renderPersist();});
const reportSave=(r:SaveReport)=>{if(r.ok)askKeep();const t=saveText(r,dateLabel);if(t)(r.ok?status:fail)(t);};
const saves=new SaveManager(saveStore,dumpWorker,()=>ledger.loadSeq,reportSave);
// Render-side interpolation between fixed ticks: HUD numbers ease from the previous day's values, new buildings grow in.
const hud=Hud(markers,()=>({city,sim,analysis,tool,camera,cityVersion:scene.cityVersion,selectedId,selectedStreet,stress,expandView,photo:photoOn(),celebrating:celeb.active}),{
 sound,edit,autoSave:()=>saves.autoSave(),updateInstallmentOption:()=>toolsUI.updateInstallmentOption(),renderLines:()=>toolsUI.renderLines(),placeBuildingCard:()=>placeBuildingCard(),
 closeDrawers:()=>cityUI.closeDrawers(),locate:(spot,what)=>locate(spot,what),party:()=>party('small'),
 selectTool:t=>toolsUI.selectTool(t),selectService:k=>toolsUI.selectService(k),clearServicePreview:()=>toolsUI.clearServicePreview(),setLayer:(l,a)=>toolsUI.setLayer(l,a),setExpandView:on=>toolsUI.setExpandView(on)
});
const {status,dismissStatus,fail,updateHud,updateGuide,updateAlerts}=hud;
const workAccess=WorkAccessOverlay(workMarkers,b=>{follow.stop();camera={...camera,...centerOn(b,visibleRect(),camera.zoom,.9,iso)};render();});
const born=new Map<number,number>();
let workerStepMs=0,snapshots=0,applyMs=0,startupReady=false,rawTruckDayMs=DAY_MS[1],lastSnapAt=0; const timelapse=new TimelapseClock();
// Snapshots older than the last edit we sent are stale: only their events (sounds, milestones, the auto-save) count.
function onSnapshot(s:Snapshot,use:'stale'|'current',list:Building[]|null){
 const ev=s.events;snapshots++;
 if(ev.grown)sound.grow();
 for(const m of ev.milestones)celebrate(m);
 for(const g of ev.goals){status(zh`目标「${g.name}」达成：${g.line}${s.sim.free?'':paren(`+¥${g.reward.toLocaleString(LOCALE)}`)}`);sound.milestone();party('small');if(g.facade){for(const s of sprites.values()){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();}sprites.clear();changed();}}
 if(ev.monthEnd&&s.sim.lastIncome>s.sim.lastUpkeep)sound.coin();
 if(ev.monthEnd)paintChallengeNote(city,s.sim);
 // Festivals (#82): a notice a week ahead, a word when one starts, and the summary when it ends.
 if(ev.festival){status(festivalSummary(ev.festival),'ambient');sound.milestone();}else if(ev.days)hud.festNotice(s.sim.day);
 if(ev.burned?.length){const {x,y}=ev.burned.at(-1)!;status(zh`${x}, ${y} · 那栋楼烧没了，街坊都惦记着。`);}
 // Back up the exact month end; the primary save uses a fresh worker dump.
 if(s.monthEnd)void saves.saveMonthEnd({gen:ledger.loadSeq,city:cityId,game:{...s.monthEnd,savedAt:Date.now()}});
 // A challenge met (#84): said once and last (a festival line in the same days would hide it), with the stamp in the city list.
 if(ev.challenge){const ch=challengeById(ev.challenge);if(ch){status(zh`挑战「${ch.name}」完成了，用了 ${s.sim.chMonths} 个月。城市列表里盖上了章。`);sound.milestone();party('small');}}
 const due=timelapse.observe(ledger.loadSeq,s.sim.day,ev.days>0,use==='current'&&!!list&&!!cityId&&!photoOn()); if(use==='stale'||!list)return;
 workerStepMs=s.stepMs;if(Number.isFinite(s.dayMs))rawTruckDayMs=s.dayMs;
 const now=performance.now();lastSnapAt=now;
 // New buildings rise and settle (growth.ts); with reduced motion they appear at full height at once.
 recordAppearances(city.buildings,list,born,now,ev.days>0,reducedMotion.matches);
 hud.snapshot(s,now);
 const level=sim.milestone, scenarioStage=sim.scenarioStage;
 city.setBuildings(list,s.nextId);city.roads.set(s.roads);city.zones.set(s.zones);city.open.set(s.open);sim=s.sim;
 if(sim.milestone!==level)refreshUnlocks();if(sim.scenarioStage!==scenarioStage){paintScenario(sim);saves.autoSave();}
 if(s.analysis)analysis=s.analysis;
 autoBuild.tick();
 hud.foodDays(ev.days);
 if(!photoOn()&&seasonOf(sim.day)!==season){const next=seasonOf(sim.day);cityMotion.beginSeason(season,next,sim.day,reducedMotion.matches||!speed);if(!cityMotion.mixing)season=next;if(ev.days)status(zh`${SEASON_LABEL[next]}天到了。`,'ambient');}
 mapChanged();if(due!==null&&cityId)keepTimelapse(cityId,due);refreshBuildingCard();hud.update();toolsUI.refreshExpand();updateGuide();updateAlerts();applyMs=performance.now()-now;
}
let selectedLot:{x:number;y:number}|null=null,panDirty=false;
function visibleRect(){const top=document.querySelector('.topbar')!.getBoundingClientRect().bottom,dock=document.querySelector('.dock')!.getBoundingClientRect().top,rail=document.querySelector('.info-rail')!.getBoundingClientRect().right;
 return {x0:Math.min(rail,innerWidth/3),y0:top,x1:innerWidth,y1:Math.max(top+120,dock)};}
function finishCamera(mode:'takeover'|'finish'){const r=motion.stop(mode,camera);camera=r.camera;if(r.arrive)r.arrive();return r;}
function jumpTo(spot:Spot,what:string){follow.stop();finishCamera('takeover');const dest={...camera,...centerOn(spot,visibleRect(),camera.zoom,.9,project(camera.facing))};hud.focus(spot);hideBuildingCard();
 camera=motion.startFly(camera,dest,{w:innerWidth,h:innerHeight},()=>{const b=spot.id!=null?city.buildings.get(spot.id):undefined;if(b)showBuildingCard(b);else if(!showLotCard(spot.tx,spot.ty))hideBuildingCard();},reducedMotion.matches);hud.paintProblems();render();status(zh`已定位：${what}`);return dest;}
function locate(spot:Spot,what:string){return jumpTo(spot,what);}
hud.bindTrends();
function refreshUnlocks(){toolsUI.refreshExpand();
 // Challenge rules (#84): locked tiles say why; a locked pick falls back to one the map allows.
 {const f=paintLocks(sim,indZone,roadLevel);indZone=f.indZone;roadLevel=f.roadLevel;}paintChallengeNote(city,sim);
 document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>{const k=b.dataset.service as Facility,open=canUse(sim,k),info=facilityInfo(k);b.disabled=!open;b.classList.toggle('locked',!open);
  // Landmarks (#78): no upkeep, one per city.
  const built=k==='airport'?!!airportIn(city):k==='university'?!!universityIn(city):isLandmark(k)&&!!landmarkIn(city,k);b.classList.toggle('built',built);
  b.querySelector('span')!.textContent=!open?zh`居民 ${MILESTONES[unlockLevel(k)].pop} 解锁`:built?zh('已建成 · 每城一座'):sim.free&&isWaste(k)?zh('自由建造 · 免费'):`¥${info.cost.toLocaleString(LOCALE)}${info.upkeep?zh` · 月 ¥${info.upkeep}`:' · 3×3'}`;});
 // #78: the 标准 / 大型 switch appears once a large facility is unlocked (城区); before that the panel stays as it was.
 if(!toolsUI.largeFacilitiesAvailable()&&toolsUI.serviceSize==='large')toolsUI.serviceSize='small';
 if(!canUse(sim,serviceKind)&&(isLarge(serviceKind)||isFreight(serviceKind)||isPassenger(serviceKind))&&!toolsUI.largeFacilitiesAvailable())toolsUI.selectService('utility');
 else toolsUI.paintFacilityGroups();
 const bus=canUse(sim,'bus'),tram=canUse(sim,'tram');document.querySelectorAll<HTMLButtonElement>('[data-transit]').forEach(b=>b.classList.toggle('locked',!bus||(!tram&&TRAM_MODES.includes(b.dataset.transit as TransitMode))||(METRO_TOOLS.has(b.dataset.transit!)&&!canUse(sim,'metro'))||(b.dataset.transit==='ferry'&&!canUse(sim,'ferry'))));
 if(tool==='transit')toolsUI.selectTransitMode(transitMode);
}
let bannerTimer=0;
function celebrate(m:Milestone){
 $('#banner-name').textContent=m.name;$('#banner-line').textContent=m.line;
 $('#banner-reward').textContent=sim.free?zh('自由建造 · 只记下这一刻'):[m.reward?zh`奖励 ${yuan(m.reward)}`:'',m.unlocks.length?zh`解锁 ${m.unlocks.map(u=>UNLOCK_LABEL[u]).join(ENUM)}`:''].filter(Boolean).join(' · ');
 const b=$('#banner');b.hidden=false;b.classList.remove('show');void b.offsetWidth;b.classList.add('show');clearTimeout(bannerTimer);bannerTimer=window.setTimeout(()=>{b.hidden=true;},6000);
 sound.milestone();refreshUnlocks();
 const id=cityId,level=MILESTONES.findIndex(x=>x.pop===m.pop);if(id&&level>0)albumDue.push({id,level,name:m.name});
 party('big');
}
// The album picture of a milestone waits for the celebration's pull-out to finish, so its one-off render cost lands while the
// camera holds on the whole city (or at once when there is no camera move). Taken in celebrationFrame.
let albumDue:{id:string;level:number;name:string}[]=[];
// ?e2e runs keep the camera still (tests click tiles through it) unless ?celebrate asks for the full show.
let stillWhy=''; // why the last celebration kept the camera still (harness / tests)
const celebCamera=!E2E||new URLSearchParams(location.search).has('celebrate');
function party(size:CelebSize){
 if(reducedMotion.matches){stillWhy='reduced';return;} // only the banner
 const box=builtBox(city);
 stillWhy=size==='small'?'small':!celebCamera?'e2e':!box?'empty':photoOn()?'photo':expandView?'expand':input.gesture.active?'drag':dialogOpen()?'dialog':'';
 const move=!stillWhy;
 celeb.start(size,{...camera},move?wholeCity(box!,{w:innerWidth,h:innerHeight},camera,iso):null);
 $('#banner-skip').hidden=!celeb.moving;
}
function endParty(){const r=celeb.skip();if(r.camera){camera={...camera,...r.camera};render();}$('#banner-skip').hidden=true;}
function celebrationFrame(dt:number){
 const f=celeb.frame(dt,{w:innerWidth,h:innerHeight});
 if(f.camera){camera={...camera,...f.camera};render();}
 if(f.done)$('#banner-skip').hidden=true;
 const was=glow>0;glow=f.glow;if((glow>0)!==was)scene.updateObjects();
 if(albumDue.length&&celeb.phase!=='out'){const due=albumDue;albumDue=[];for(const d of due)if(cityId===d.id)keepAlbumPhoto(d.id,d.level,d.name);}
}
// Any click, wheel or key skips. A click on the map while the camera is moving is swallowed (it would land somewhere the
// player did not aim); Esc only skips.
bindCelebrationInput(app.canvas,()=>celeb,endParty);
const groundChunks=GroundChunks(groundLayer,lampLayer,infoLayer,()=>({city,sim,analysis,season,grid,zoning:tool==='zoneR'||tool==='zoneC'||tool==='zoneI',layer:layerFade.displayed,layerData:link.layerData,coveragePreview,camera,roadAt:i=>cityMotion.roadAt(city,i),zoneAt:i=>cityMotion.zoneAt(city,i),tileSeason:(x,y)=>cityMotion.tileSeasonAt(x,y,season)}),visibleBounds,app.renderer);
function visibleBounds(){const x=annualView?(innerWidth-ALBUM_FRAME.w)/2:0,y=annualView?(innerHeight-ALBUM_FRAME.h)/2:0,r=innerWidth-x,b=innerHeight-y+180;const p=[uniso((x-camera.x)/camera.zoom,(y-camera.y)/camera.zoom),uniso((r-camera.x)/camera.zoom,(y-camera.y)/camera.zoom),uniso((x-camera.x)/camera.zoom,(b-camera.y)/camera.zoom),uniso((r-camera.x)/camera.zoom,(b-camera.y)/camera.zoom)];return {x0:Math.max(0,Math.floor(Math.min(...p.map(v=>v.x)))-3),x1:Math.min(city.size-1,Math.ceil(Math.max(...p.map(v=>v.x)))+3),y0:Math.max(0,Math.floor(Math.min(...p.map(v=>v.y)))-3),y1:Math.min(city.size-1,Math.ceil(Math.max(...p.map(v=>v.y)))+3)};}
const scene=Scene({
 get underground(){return underground;},get groundLayer(){return groundLayer;},get waterFxLayer(){return waterFxLayer;},get shadowLayer(){return shadowLayer;},get time(){return ambience.time;},get rain(){return ambience.mix.rain;},get cloud(){return ambience.mix.cloud;},
 get lampLayer(){return lampLayer;},get trashBags(){return trashBags;},
 get cars(){return cars;},get trainLayer(){return trainLayer;},
 get objects(){return objects;},get streetLayer(){return streetLayer;},get shoppingSigns(){return shoppingSigns;},
 get fx(){return fx;},get vehicles(){return vehicles;},
 get pedestrians(){return pedestrians;},get festive(){return festive;},
 get reducedMotion(){return reducedMotion;},get glow(){return glow;},
 get growth(){return growth;},get cityMotion(){return cityMotion;},get landed(){return landed;},
 get born(){return born;},get cache(){return cache;},
 get sim(){return sim;},get city(){return city;},
 get analysis(){return analysis;},get camera(){return camera;},
 get sprites(){return sprites;},get ordered(){return ordered;},set ordered(value){ordered=value;},
 get season(){return season;},get tint(){return tint;},
 get night(){return night;},get numberDuration(){return hud.numberDuration;}
},{
 facadeOf:(...args)=>facadeOf(...args),visibleBounds:(...args)=>visibleBounds(...args),
 xray:()=>{if(!aiming||albumBusy||photoOn()||dialogOpen()||!(input.xray||tool==='road'||tool==='erase'||tool==='service'||tool==='transit'||zoneFor(tool)))return null;const d=toolsUI.drag,dragging=!!d&&(d.start.x!==d.end.x||d.start.y!==d.end.y);return {cell:toolsUI.cell(pointer.x,pointer.y),skip:tool!=='erase'||dragging?undefined:toolsUI.hitBuilding(pointer.x,pointer.y)?.id};}
});
function applyLayerLight(){infoLayer.alpha=underground.on?0:layerFade.alpha;objects.alpha=annualView||underground.on?1:layerFade.dim;festive.ground.alpha=festive.air.alpha=objects.alpha;workMarkers.visible=layer==='workAccess'&&!underground.on;incidentMarkers.visible=!underground.on&&!annualView&&!photoOn();}
let renderedFacing:Facing=0;
function render(){const facing=camera.facing??0,turned=facing!==renderedFacing;renderedFacing=facing;
 if(turned){groundChunks.reorient();ambience.resetSmoke();hud.paintProblems();}
 if(turned||albumBusy)vehicles.redraw(city,city.size,facing);
 scene.paintSky();applyLayerLight();paintIncidentMarkers(incidentMarkers,city,sim,iso);if(layer==='workAccess')workAccess.paint(city,analysis?.traffic.employment??null,facing);cars.alpha=streetLayer.alpha=underground.on?.15:1;world.position.set(camera.x,camera.y);world.scale.set(camera.zoom);paper.place(camera);groundChunks.paintGround(turned);paintUnderground(undergroundLayer,city,sim,analysis,visibleBounds(),underground.on,project(facing));scene.updateObjects();scene.paintTrashBags();scene.paintStreetNames();paintFestive();toolsUI.paintHover();updateHud();}
function setTransitionMs(ms:number){const duration=Number.isFinite(ms)?Math.max(0,ms):0;scene.transitionMs=groundChunks.transitionMs=duration;layerFade.scale=reducedMotion.matches?0:duration/3000;ambience.lightTransitionMs=duration/3;layerFade.update(0);}
setTransitionMs(E2E?0:3000);
function finishTransitions(){const to=cityMotion.finish();if(to)season=to;finishCamera('finish');scene.updateObjects();groundChunks.finishTransitions();scene.finishTransitions();render();}
// How lively today's festival is (#82), recomputed once per festival day and city change.
let liveKey='',liveNow=0;
function festLive(){const on=festivalOn(sim.day);if(!on)return 0;const k=`${sim.day}|${scene.cityVersion}|${fundingOf(sim).festival}`;if(k!==liveKey){liveKey=k;liveNow=liveliness(city,sim,on.fest.id).live;}return liveNow;}
function paintFestive(){festive.update({city,day:sim.day,bounds:visibleBounds(),version:scene.cityVersion,live:festLive(),zoom:camera.zoom,facing:camera.facing});festive.ground.alpha=festive.air.alpha=objects.alpha;}
const toolsUI=ToolsUI({
 get resZone(){return resZone;},set resZone(value){resZone=value;},get indZone(){return indZone;},set indZone(value){indZone=value;},
 get roadLevel(){return roadLevel;},set roadLevel(value){roadLevel=value;},get green(){return green;},set green(value){green=value;},
 get underground(){return underground;},get TRAM_MODES(){return TRAM_MODES;},
 get transitMode(){return transitMode;},set transitMode(value){transitMode=value;},get draft(){return draft;},set draft(value){draft=value;},
 get draftP(){return draftP;},set draftP(value){draftP=value;},get layerBeforeTransit(){return layerBeforeTransit;},set layerBeforeTransit(value){layerBeforeTransit=value;},
 get payInParts(){return payInParts;},set payInParts(value){payInParts=value;},get sound(){return sound;},
 get app(){return app;},get overlay(){return overlay;},get overlayLayer(){return overlayLayer;},
 get vehicles(){return vehicles;},get reducedMotion(){return reducedMotion;},
 get growth(){return growth;},get sim(){return sim;},
 get expandView(){return expandView;},set expandView(value){expandView=value;},get city(){return city;},
 get tool(){return tool;},set tool(value){tool=value;},get hover(){return hover;},
 get serviceKind(){return serviceKind;},set serviceKind(value){serviceKind=value;},get layer(){return layer;},set layer(value){layer=value;link.selectLayer(isOnDemandLayer(value)?value:null);layerFade.select(value);},
 get analysis(){return analysis;},get layerBeforeService(){return layerBeforeService;},set layerBeforeService(value){layerBeforeService=value;},
 get coveragePreview(){return coveragePreview;},set coveragePreview(value){coveragePreview=value;},get previewKey(){return previewKey;},set previewKey(value){previewKey=value;},
 get previewChunks(){return previewChunks;},set previewChunks(value){previewChunks=value;},get selectedId(){return selectedId;},set selectedId(value){selectedId=value;},
 get pointer(){return pointer;},get camera(){return camera;},
 get depthItems(){return scene.depthItems;},get ledger(){return ledger;},
 get cityVersion(){return scene.cityVersion;},get groundChunks(){return groundChunks;}
},{
 zoneFor:(...args)=>zoneFor(...args),edit:(...args)=>edit(...args),
 status:(...args)=>status(...args),dismissStatus,fail:(...args)=>fail(...args),
 closeDrawers:(...args)=>cityUI.closeDrawers(...args),party:(...args)=>party(...args),
 updateHud:(...args)=>updateHud(...args),updateGuide:(...args)=>updateGuide(...args),
 changed:(...args)=>changed(...args),mapChanged:(...args)=>mapChanged(...args),
 hideBuildingCard:(...args)=>hideBuildingCard(...args),render:(...args)=>render(...args),
 askChoice:(...args)=>cityUI.askChoice(...args)
});
hud.bindDemandTips();
autoBuild=AutoBuildUI(()=>({city,sim,speed,seq:ledger.sentSeq,analysis}),edit,()=>{if(shouldAutoResumeOnAutoBuild({waiting:awaitFirstBuild,speed,lastSpeed}))cityUI.setSpeed(1);});
function mapChanged(){scene.cityVersion++;groundChunks.markChanges();if(tool==='service')refreshUnlocks();render();}
const changed=mapChanged;
function hideBuildingCard(){const hadSelection=selectedId!==null;$('#building-card').hidden=true;selectedId=null;selectedLot=null;selectedStreet=null;if(hadSelection)toolsUI.paintHover();}
let cardMonth:SimState['buildingMonth']=null;trackPointer();function openCard(){const card=$('#building-card'),opening=card.hidden;card.hidden=false;placeBuildingCard();toolsUI.paintHover();if(opening)popFrom(card);}
function districtCard(b:Building){syncDistrictCard($('#card-body'),city,b,analysis?.districts??[],sim.districtNames,(block,name)=>{const r=edit({t:'districtName',block,name});if(r.ok){saves.autoSave();scene.paintStreetNames();status(zh('町名已保存。'));}else if(r.msg)fail(r.msg);});}
function showBuildingCard(b:Building){const body=$('#card-body'),same=selectedId===b.id,moreOpen=same&&!!body.querySelector<HTMLDetailsElement>('details.card-more')?.open,libraryOpen=same&&!!body.querySelector<HTMLDetailsElement>('.home-library details')?.open;const before=same&&!$('#building-card').hidden?readCard(body):null;selectedId=b.id;selectedLot=null;selectedStreet=null;cardMonth=sim.buildingMonth;body.innerHTML=`<section data-incident-rows>${incidentRows(b,sim.recentIncidents)}</section>`+settledBuildingCard(b,cardMonth,analysis)+(b.kind==='landfill'&&(b.fill??0)>=GARBAGE.landfillCap?`<button type="button" id="landfill-park" class="btn-text">${zh`改造成公园 · ${sim.free?zh('免费'):`¥${GARBAGE.conversion}`}`}</button>`:'');if(moreOpen){const d=body.querySelector<HTMLDetailsElement>('details.card-more');if(d)d.open=true;}if(libraryOpen){const d=body.querySelector<HTMLDetailsElement>('.home-library details');if(d)d.open=true;}districtCard(b);body.onclick=e=>{const t=(e.target as Element).closest<HTMLElement>('[data-locate]'),w=t?city.buildings.get(Number(t.dataset.locate)):undefined;if(w)locate({x:w.x,y:w.y,w:w.w,d:w.d,tx:w.x,ty:w.y,id:w.id,tiles:w.w*w.d},t!.textContent??'');};const convert=document.querySelector<HTMLButtonElement>('#landfill-park');if(convert)convert.onclick=()=>{const result=toolsUI.act({t:'landfillPark',id:b.id});if(result.ok){changed();showBuildingCard(city.at(b.x,b.y)!);}else fail(result.msg??zh('暂时无法改造。'));};openCard();if(before)easeCard(body,before);}
function placeBuildingCard(){const card=$('#building-card'),g=$('#guide');if(card.hidden)return;if(g.hidden||innerWidth<=760){card.style.top='';card.style.maxHeight='';return;}
 const top=Math.round(g.getBoundingClientRect().bottom+12);card.style.top=`${top}px`;card.style.maxHeight=`${Math.max(160,innerHeight-top-140)}px`;}
function showLotCard(x:number,y:number){const r=inspectLot(city,sim,analysis,x,y);if(!r)return false;selectedId=null;selectedStreet=null;selectedLot={x,y};
 $('#card-body').innerHTML=`<div class="panel-title">${r.title}<small>${x}, ${y}</small></div><div class="eyebrow">${r.ok?zh('可以生长'):zh('为什么不生长')}</div><ul class="reasons${r.ok?' ok':''}">${r.reasons.map(t=>`<li>${t}</li>`).join('')}</ul>`;
 openCard();return true;}
const STREET_KIND:{[k:number]:string}={1:zh('街道'),2:zh('小路'),3:zh('大道')};
function showStreetCard(x:number,y:number){
 const map=streetsOf(city,sim.streets),s=streetAt(map,x,y,city.size);if(!s)return false;
 selectedId=null;selectedLot=null;selectedStreet={at:s.anchor,axis:s.axis};
 const keep=document.activeElement?.id==='street-name'?($('#street-name') as HTMLInputElement).value:null;
 const hint=s.renamed?`<p class="note" title="${zh`留空可恢复自动生成的名字`}">↺ ${s.auto}</p>`:'';
 $('#card-body').innerHTML=`<div class="panel-title">${s.name}<small>${STREET_KIND[s.level]??zh('道路')}</small></div><label class="row city-name-row">${zh`街名`} <input id="street-name" type="text" maxlength="16" value="${(keep??s.name).replace(/"/g,'&quot;')}" autocomplete="off" spellcheck="false" placeholder="${s.auto}" title="${zh`改过的名字会记进存档；留空则恢复自动生成的名字`}"></label>${hint}`;
 const input=$('#street-name') as HTMLInputElement;
 input.addEventListener('change',()=>{const r=edit({t:'street',at:s.anchor,axis:s.axis,name:input.value});if(r.msg)status(r.msg);saves.autoSave();scene.paintStreetNames(true);showStreetCard(x,y);});
 openCard();return true;
}
function refreshBuildingCard(){if(selectedStreet){if(document.activeElement?.id==='street-name')return;const n=city.size,s=selectedStreet;if(!showStreetCard(s.at%n,(s.at/n)|0))hideBuildingCard();return;}if(selectedLot){if(!showLotCard(selectedLot.x,selectedLot.y)){const b=city.buildings.get(city.cells[selectedLot.y*city.size+selectedLot.x]);if(b)showBuildingCard(b);else hideBuildingCard();}return;}if(selectedId==null)return;const b=city.buildings.get(selectedId);if(!b){hideBuildingCard();return;}if(cardMonth!==sim.buildingMonth&&!document.activeElement?.closest('#district-card'))showBuildingCard(b);else{districtCard(b);const incidents=document.querySelector('[data-incident-rows]');if(incidents)incidents.innerHTML=incidentRows(b,sim.recentIncidents);const delivery=document.querySelector('[data-raw-delivery]');if(delivery)delivery.innerHTML=rawDeliveryRows(b,analysis);}}
$('#card-close').onclick=()=>hideBuildingCard();
const input=new Input({
 camera:()=>camera,city:()=>(expandView||(underground.on&&tool==='transit'&&(transitMode==='tunnel'||transitMode==='metrostation'||transitMode==='line')))?undefined:city,panMode:()=>tool==='select'||toolsUI.eyedropper||photoOn(),dialogOpen:()=>dialogOpen(),toolCount:TOOLS.length,
 dragMode:()=>!!(tool==='road'||tool==='erase'||zoneFor(tool)||(tool==='transit'&&(transitMode==='lane'||transitMode==='track'||transitMode==='tunnel'))),
 interrupt:()=>{finishCamera('takeover');render();},pointer:p=>{pointer=p;},pan:(p,moved,ts)=>{if(follow.active&&!moved)return;follow.stop();if(ts!=null)motion.recordPan(p.x,p.y,ts/1000);camera.x=p.x;camera.y=p.y;panDirty=true;},
 hover:(p,screen)=>{hover=p;aiming=true;if(toolsUI.drag)toolsUI.drag.end=hover;toolsUI.picked=tool==='erase'?toolsUI.hitBuilding(screen.x,screen.y):undefined;toolsUI.paintHover();},
 dragStart:p=>{toolsUI.drag={start:p,end:p};toolsUI.paintHover();},
 release:(c,screen,{pan,button,moved,space},alt)=>{ // Only a plain left click opens the building card; right / middle drags just pan.
 if(pan){if(moved){camera=motion.releasePan(camera,reducedMotion.matches);render();}if(photoOn()||moved||button!==0||space)return;if(expandView){void toolsUI.expandClick(c);return;}
  if(toolsUI.eyedropper||(tool==='select'&&alt)){toolsUI.pickTool(screen);return;}
  if(tool==='select'){const subject=!underground.on&&hitFollow(screen,camera,[...vehicles.followSubjects.filter(v=>v.kind!=='bus'&&v.kind!=='tram'),...scene.followMovers],s=>scene.followOccluded(screen,t=>app.renderer.extract.pixels(t),s));if(subject){hideBuildingCard();follow.start(subject,ambience.time);return;}follow.stop();const b=toolsUI.hitBuilding(screen.x,screen.y);if(toolsUI.inspectAt(underground.on?pickCell(camera,screen.x,screen.y):c,b))hideBuildingCard();else if(b)showBuildingCard(b);else if(!(c.x>=0&&c.y>=0&&c.x<city.size&&c.y<city.size&&(showLotCard(c.x,c.y)||showStreetCard(c.x,c.y))))hideBuildingCard();}return;}
 const d=toolsUI.drag;toolsUI.drag=null;
 if(tool==='road'&&d){const [a,b]=screenL(toolsUI.clampCell(d.start),toolsUI.clampCell(c),camera.facing);toolsUI.act({t:'road',a,b,level:roadLevel});}
 else if(zoneFor(tool)&&d)toolsUI.act({t:'zone',a:d.start,b:c,z:zoneFor(tool)!});
 else if(tool==='erase'&&d){const b=!moved?toolsUI.hitBuilding(screen.x,screen.y):undefined;
  if(b)toolsUI.act({t:'erase',id:b.id});
  else if(!clearCutsOutside(city,d.start,c))toolsUI.act({t:'clear',a:d.start,b:c});
  else{const a=d.start;void cityUI.askChoice(zh('拆掉最后一个城外出入口？'),zh('这是最后一段通到地图边缘的道路。拆掉后没人能从城外搬进来，住宅会停止增长。'),[['cancel',zh('保留'),true],['ok',zh('仍然拆除')]]).then(k=>{if(k==='ok')toolsUI.act({t:'clear',a,b:c});});}}
 else if(tool==='tree'&&!moved)toolsUI.act(green<0?{t:'tree',p:c}:{t:'tree',p:c,decor:green});
 else if(tool==='service'&&!moved)toolsUI.act({t:'service',kind:serviceKind,p:toolsUI.serviceAt(c),installments:payInParts&&canInstall(sim,toolsUI.placementCost())});
 else if(tool==='transit'&&d&&(transitMode==='lane'||transitMode==='tunnel'||transitMode==='track')){const [a,b]=screenL(toolsUI.clampCell(d.start),toolsUI.clampCell(c),camera.facing);toolsUI.act({t:transitMode,a,b});}
 else if(tool==='transit'&&!moved)toolsUI.transitClick(c,screen.x,screen.y);
 changed();toolsUI.showCostTag(null);},
 cancel:()=>{follow.stop();motion.releasePan(camera,true);toolsUI.drag=null;toolsUI.showCostTag(null);},
 leave:()=>{hover=null;aiming=false;toolsUI.paintHover();toolsUI.showCostTag(null);},
 blur:()=>{toolsUI.drag=null;},hidden:()=>{if(cityId)saves.autoSave();},
 zoom,tool:index=>toolsUI.toggleTool(TOOLS[index]),
 command:command=>{switch(command){
  case 'undo':toolsUI.undoLast();break;
  case 'redo':toolsUI.redoLast();break;
  case 'debug':cityUI.setDebug(!cityUI.debugMode,true);break;
  case 'escape':if(follow.stop())return;if(toolsUI.eyedropper){toolsUI.setEyedropper(false);return;}if(expandView){toolsUI.setExpandView(false);return;}if(!$('#building-card').hidden){hideBuildingCard();return;}if(Array.from(document.querySelectorAll('.drawer')).some(d=>!(d as HTMLElement).hidden)){cityUI.closeDrawers();return;}toolsUI.selectTool('select');break;
  case 'eyedropper':if(!photoOn()&&!expandView&&!input.gesture.active)toolsUI.setEyedropper(!toolsUI.eyedropper);break;
  case 'sound':toggleSound();break;
  case 'ui':toggleUI();break;
  case 'underground':underground.toggle();toolsUI.setUnderground();break;
  case 'grid':toggleGrid();break;
  case 'rotate-left':rotate(-1);break;
  case 'rotate-right':rotate(1);break;
  case 'pause':cityUI.setSpeed(speed?0:lastSpeed);break;
 }}});
input.bindPointer(app.canvas);const gamepadFrame=input.bindGamepad(app.canvas,()=>TOOLS.indexOf(tool),()=>photoOn()||albumBusy||celeb.moving);window.addEventListener('wheel',()=>follow.stop(),{capture:true,passive:true});
function zoom(value:number,x=innerWidth/2,y=innerHeight/2,dx=0,dy=0,smooth=false){
 follow.stop();const at={x:x-dx,y:y-dy};let cam=motion.applyZoom(camera,value,at,smooth&&!dx&&!dy,reducedMotion.matches);
 if(dx||dy)cam={...cam,x:cam.x+dx,y:cam.y+dy};camera=cam;render();
}
function rotate(delta:-1|1){
 if(input.gesture.active||dialogOpen())return;
 follow.stop();endParty();finishCamera('takeover');
 const shot=reducedMotion.matches?null:app.renderer.extract.canvas({target:app.stage,frame:new Rectangle(0,0,innerWidth,innerHeight)}) as HTMLCanvasElement;
 camera=rotateCamera(camera,{x:innerWidth/2,y:innerHeight/2},delta);
 hover=null;toolsUI.showCostTag(null);growth.clear();render();motion.turn.play(shot,delta,reducedMotion.matches);
}
function toggleGrid(){grid=!grid;const b=$('#grid');b.textContent=grid?zh('▦ 隐藏网格'):zh('▦ 网格');b.setAttribute('aria-pressed',String(grid));groundChunks.paintGround();}
$('#grid').onclick=toggleGrid;
function home(){follow.stop();finishCamera('takeover');const z=Math.min(.82,Math.max(.35,(innerWidth-80)/1250)),p=scenarioCenter(sim.scenario,city.size)??startView(city.size,city.land),w=iso(p.x,p.y);
 // Centred between the top bar and the dock row, so the folded 公共 panel above the dock leaves the start in view (#347).
 const top=document.querySelector('.topbar')!.getBoundingClientRect().bottom,bottom=document.querySelector('.dock-row')!.getBoundingClientRect().top;
 camera={...camera,x:innerWidth*.51-w.x*z,y:(top+bottom)/2-w.y*z,zoom:z};render();}
$('#reset').onclick=home;

const cityUI=CityUI({
 get sound(){return sound;},get streetLayer(){return streetLayer;},
 get vehicles(){return vehicles;},get ambience(){return ambience;},
 get occlusionTraffic(){return occlusionTraffic;},set occlusionTraffic(value){occlusionTraffic=value;},get celeb(){return celeb;},
 get glow(){return glow;},set glow(value){glow=value;},get growth(){return growth;},get cityMotion(){return cityMotion;},
 get landed(){return landed;},get born(){return born;},
 get cache(){return cache;},get sim(){return sim;},set sim(value){sim=value;},
 get expandView(){return expandView;},set expandView(value){expandView=value;},get city(){return city;},set city(value){city=value;},
 get speed(){return speed;},set speed(value){speed=value;},get lastSpeed(){return lastSpeed;},set lastSpeed(value){lastSpeed=value;},get awaitFirstBuild(){return awaitFirstBuild;},set awaitFirstBuild(value){awaitFirstBuild=value;},
 get stress(){return stress;},set stress(value){stress=value;},get layer(){return layer;},
 get analysis(){return analysis;},set analysis(value){analysis=value;},get coveragePreview(){return coveragePreview;},set coveragePreview(value){coveragePreview=value;},
 get previewKey(){return previewKey;},set previewKey(value){previewKey=value;},get previewChunks(){return previewChunks;},set previewChunks(value){previewChunks=value;},
 get selectedId(){return selectedId;},set selectedId(value){selectedId=value;},get selectedStreet(){return selectedStreet;},
 get sprites(){return sprites;},get season(){return season;},set season(value){season=value;},
 get link(){return link;},get cityId(){return cityId;},set cityId(value){cityId=value;},
 get saves(){return saves;},get persistState(){return persistState;},
 get hud(){return hud;},get cityVersion(){return scene.cityVersion;},set cityVersion(value){scene.cityVersion=value;},
 get selectedLot(){return selectedLot;},set selectedLot(value){selectedLot=value;},get albumDue(){return albumDue;},set albumDue(value){albumDue=value;},
 get groundChunks(){return groundChunks;},get streetPaint(){return scene.streetPaint;},set streetPaint(value){scene.streetPaint=value;}
},{
 freshSim:(...args)=>freshSim(...args),edit:(...args)=>edit(...args),
 loadWorker:(...args)=>loadWorker(...args),dumpWorker:(...args)=>dumpWorker(...args),
 status:(...args)=>status(...args),fail:(...args)=>fail(...args),
 locate:(...args)=>locate(...args),selectTool:(...args)=>toolsUI.selectTool(...args),
 selectService:(...args)=>toolsUI.selectService(...args),clearServicePreview:(...args)=>toolsUI.clearServicePreview(...args),
 setLayer:(...args)=>toolsUI.setLayer(...args),updateGuide:(...args)=>updateGuide(...args),
 updateAlerts:(...args)=>updateAlerts(...args),changed:(...args)=>changed(...args),
 refreshUnlocks:(...args)=>refreshUnlocks(...args),hideBuildingCard:(...args)=>hideBuildingCard(...args),
 playSound:(...args)=>toolsUI.playSound(...args),home:(...args)=>home(...args)
});
// Photo mode (#83, photoui.ts): the city pauses and tool overlays, markers and info layers step aside; the chosen time,
// season and weather are a look only. Leaving restores the light, the season of the sim date, the overlays and the speed.
let photoKeep:{speed:number;grid:boolean}|null=null;
wirePhoto({
 enter:()=>{photoKeep={speed,grid};cityUI.setSpeed(0);cityUI.closeDrawers();hideBuildingCard();if(grid)toggleGrid();overlayLayer.visible=markerLayer.visible=infoLayer.visible=false;},
 exit:()=>{const k=photoKeep!;photoKeep=null;ambience.release();overlayLayer.visible=markerLayer.visible=infoLayer.visible=true;cityMotion.finish();if(seasonOf(sim.day)!==season){season=seasonOf(sim.day);changed();}if(k.grid)toggleGrid();cityUI.setSpeed(k.speed);},
 pose:p=>{ambience.hold(p.time,p.weather);const s=p.season??seasonOf(sim.day);if(s!==season){cityMotion.finish();season=s;changed();}},
 capture:async(f,scale)=>{ambientFrame(0);finishTransitions();return {image:app.renderer.extract.canvas({target:app.stage,frame:new Rectangle(f.x,f.y,f.w,f.h),resolution:scale}) as HTMLCanvasElement,bg:[mul(SCENE[0],tint),mul(SCENE[1],mix(tint,0xffffff,.1))]};},
 caption:()=>({name:cityShown(sim.cityName),day:sim.day,pop:sim.pop,district:districtAtScreen(city,camera,innerWidth/2,innerHeight/2,analysis?.districts??[],sim.districtNames)}),status,fail});
document.querySelectorAll<HTMLButtonElement>('[data-turn]').forEach(b=>b.onclick=()=>rotate(b.dataset.turn==='left'?-1:1));
$('#shot').onclick=()=>{sound.click();enterPhoto();};
let albumMs=0,albumShots=0;
function albumShot(){const t0=performance.now(),image=albumCapture(false,encodeAlbumImage);albumMs=performance.now()-t0;albumShots++;return image?{image,day:sim.day,pop:sim.pop}:null;}
function albumCapture<T>(annual:boolean,encode:(cv:HTMLCanvasElement)=>T){
 const box=annual?null:builtBox(city),center=box?defaultIso((box.x0+box.x1)/2,(box.y0+box.y1)/2):defaultIso(city.size/2,city.size/2);
 const original=camera, wasGrid=grid, wasUnderground=underground.on;
 albumBusy=true;scene.settleXray();
 try{return renderAlbumImage({app,center,camera,hidden:[overlayLayer,markerLayer,infoLayer,celebLayer,growthLayer,...(annual?[sky,festive.sky,fx,metroTrains]:[])],background:hexs(mul(SCENE[1],tint))},
  {setCamera:c=>{finishCamera('takeover');camera=c;annualView=annual&&c!==original;grid=!annualView&&wasGrid;underground.on=!annualView&&wasUnderground;},render:()=>{render();scene.paintWater(0);},settle:()=>{if(annual){finishTransitions();scene.paintWater(0);}else for(let i=0;i<60&&groundChunks.pending;i++)groundChunks.paintGround();}},annual,encode);}
 finally{albumBusy=false;}
}
function keepTimelapse(id:string,day:number){albumCapture(true,cv=>encodeTimelapseFrame(cv,image=>{void saveStore.addTimelapseFrame(id,{day,image}).catch(e=>fail(zh`年度照片没存上：${saveErrorText(e)}。`));}));}
function keepAlbumPhoto(id:string,level:number,name:string){const shot=albumShot();if(shot)saveStore.addAlbumPhoto(id,{level,name,day:shot.day,pop:shot.pop,season,image:shot.image}).catch(e=>fail(zh`相册照片没存上：${saveErrorText(e)}。`));}
wireAlbum({load:id=>saveStore.getAlbum(id),loadTimelapse:id=>saveStore.getTimelapse(id),now:albumShot,status,fail});
const toggleSound=wireSoundControls(sound,status);
// Hide every HUD panel so the whole city shows; the toggle itself stays in the top-right corner.
function toggleUI(){const hide=!document.body.classList.contains('ui-hidden');if(hide){follow.stop();cityUI.closeDrawers();hideBuildingCard();}document.body.classList.toggle('ui-hidden',hide);const b=$('#hide-ui');b.innerHTML=hide?ICON.eyeOff:ICON.eye;b.setAttribute('aria-pressed',String(hide));const t=hide?zh('显示界面 · H'):zh('隐藏界面 · H');b.title=t;b.setAttribute('aria-label',t);}
$('#hide-ui').onclick=toggleUI;
function setAlwaysDay(on:boolean){ambience.alwaysDay=on;localStorage.setItem('dreamcity.alwaysDay',on?'1':'0');const b=$('#daynight');b.textContent=on?zh('☀ 一直白天'):zh('☾ 昼夜交替');b.setAttribute('aria-pressed',String(!on));}
$('#daynight').onclick=()=>setAlwaysDay(!ambience.alwaysDay);setAlwaysDay(localStorage.getItem('dreamcity.alwaysDay')==='1');
const dialogOpen=()=>albumDialog().open||cityUI.dialog.open||cityUI.welcome.open||cityUI.confirmDlg.open||industryDialog().open||serviceDialog().open||peopleDialog().open||ledgerDialog().open||scenarioDialog().open;
for(const d of [cityUI.welcome,cityUI.dialog,cityUI.confirmDlg,industryDialog(),serviceDialog(),peopleDialog(),ledgerDialog(),scenarioDialog()])d.addEventListener('close',()=>updateGuide());
// The industry panel (#103 step 5): a link jumps to its commodity's supply layer (the freight cap to the traffic layer).
wireIndustry(l=>{toolsUI.clearServicePreview();toolsUI.setLayer(l as Layer,true);});
wireServices({onSorting:on=>{toolsUI.act({t:'sorting',on});updateHud();},onBudget:(kind,budget)=>{edit({t:'budget',kind,budget});updateHud();},onLayer:l=>{toolsUI.clearServicePreview();toolsUI.setLayer(l as Layer,true);},onLocate:(spot,l)=>{toolsUI.clearServicePreview();if(l)toolsUI.setLayer(l as Layer,true);locate(spot,zh('服务缺口'));}});
wirePeople({
 onLayer:l=>{toolsUI.clearServicePreview();toolsUI.setLayer(l as Layer,true);},
 onLocate:(spot,what)=>{toolsUI.clearServicePreview();locate(spot,what);},
 onWorkAccess:()=>{
  if(underground.on){
   toolsUI.selectTool('select');
   if(underground.on){underground.toggle();toolsUI.setUnderground();}
  }
  toolsUI.clearServicePreview();hideBuildingCard();toolsUI.setLayer('workAccess');workAccess.focusFirst();
 },
});
const finishLoanEdit = (msg: string) => {
 status(msg);
 hud.snapMoney();
 updateHud();
 updateAlerts();
};
wireLedger({
 onBorrow: tier => {
  const r = toolsUI.act({ t: 'borrow', tier });
  if (r.ok) finishLoanEdit(zh`已借入${LOAN_TIERS[tier].label} ${yuan(LOAN_TIERS[tier].principal)}`);
 },
 onRepay: id => {
  const r = toolsUI.act({ t: 'repay', id });
  if (r.ok) finishLoanEdit(zh`已提前还清贷款 #${id}`);
 },
});

input.bindKeyboard();
// HUD buttons clicked with the mouse give up focus, so a later shortcut key (Space, P, 1–8) doesn't light up the keyboard focus ring on them.
document.addEventListener('click',e=>{const b=(e.target as HTMLElement).closest?.('.topbar button,.info-rail button,.dock button');if(b instanceof HTMLElement&&e.detail>0)b.blur();});
// A tap of Space toggles pause; holding it while pressing the mouse pans instead.
input.bindKeyRelease();
// A hidden tab gets no keyup either (and blur does not always fire first).
// Leaving the page (tab hidden, window closed, app quit) saves the city; hidden comes first, while the page can still finish.
input.bindVisibility();
const infoRail=$('.info-rail'),layerLegend=$('#layer-legend');
function sizeToolDock(){
 layerLegend.style.setProperty('--rail-right',`${infoRail.getBoundingClientRect().right}px`);
 const legendHeight=layerLegend.offsetHeight;
 document.documentElement.style.setProperty('--layer-legend-space',`${legendHeight ? legendHeight+12 : 0}px`);
 const guide=$('#guide'),dock=$('.dock'),top=guide.hidden?parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top')):guide.getBoundingClientRect().bottom+12;
 dock.style.setProperty('--dock-top',`${top}px`);dock.style.setProperty('--dock-row-height',`${$('.dock-row').getBoundingClientRect().height}px`);
 placeBuildingCard();
}
const dockObserver=new ResizeObserver(sizeToolDock);dockObserver.observe($('#guide'));dockObserver.observe($('.dock-row'));dockObserver.observe(layerLegend);dockObserver.observe(infoRail);
let lastWidth=innerWidth,lastHeight=innerHeight;window.addEventListener('resize',()=>{finishCamera('takeover');camera.x+=(innerWidth-lastWidth)/2;camera.y+=(innerHeight-lastHeight)/2;lastWidth=innerWidth;lastHeight=innerHeight;sizeToolDock();render();});
// The simulation clock lives in the worker; each frame only animates, interpolates and reports.
if(E2E)app.ticker.maxFPS=30;
let frames:number[]=[];app.ticker.add(t=>{
 frames.push(t.elapsedMS);if(frames.length>300)frames.shift();
 if(frames.length%30===0){const avg=frames.reduce((a,b)=>a+b,0)/frames.length;$('#perf').textContent=zh`${Math.round(1000/avg)} FPS · ${ordered.length} 可见物件 · ${cache.size} 缓存纹理 · ${city.size}² 地图 · 模拟 ${workerStepMs.toFixed(0)} ms/天（后台线程）`;}
 const dt=Math.min(t.elapsedMS,100)/1000;
 scene.transitionFrame(t.elapsedMS/1000);groundChunks.transitionFrame(t.elapsedMS/1000);
 const displayed=layerFade.displayed;layerFade.update(t.elapsedMS/1000);ambience.lightFrame(t.elapsedMS/1000);
 if(displayed!==layerFade.displayed){groundChunks.invalidateInfo();groundChunks.paintGround();}
 applyLayerLight();
 input.panFrame(dt);gamepadFrame(dt);{const step=motion.frame(dt,camera,{w:innerWidth,h:innerHeight});if(step.render||step.arrive){camera=step.camera;panDirty=false;render();step.arrive?.();}else if(panDirty){panDirty=false;render();}}
 vehicles.update(city,occlusionTraffic??analysis?.traffic??null,dt,occlusionTraffic?1:[0,1,1.5,2][speed],analysis?.moves,occlusionTraffic?.transitPlan??analysis?.transit.plan,analysis?.freight,analysis?.garbage.trips,camera.facing,ambience.time,{trucks:sim.rawFreight.trucks,day:sim.day,dayMs:speed?rawTruckDayMs:Infinity,emergencies:analysis?.emergencyTrips},analysis?.street,analysis?.stationArrivals,reducedMotion.matches&&!occlusionTraffic,analysis?.shopping.trips);
 scene.paintTrashBags();
 pedestrians.update(city,scene.cityVersion,ambience.time,dt,speed>0,reducedMotion.matches,analysis??undefined,serviceBudget(sim,'school'));
 if(follow.active){if(tool!=='select'||expandView||underground.on||toolsUI.eyedropper||photoOn()||celeb.moving||dialogOpen())follow.stop();else if(!input.gesture.active){const next=follow.update(camera,vehicles.followSubjects,[...pedestrians.walkers,...vehicles.walkers],visibleRect,dt,reducedMotion.matches);if(next!==camera){camera=next;render();}}}scene.placeWalkers();
 celebrationFrame(dt);
 growth.frame(dt);
 {const now=performance.now(),frac=speed&&Number.isFinite(rawTruckDayMs)?Math.min(1,(now-lastSnapAt)/rawTruckDayMs):0,mix=cityMotion.mix,to=mix?.to;if(mix&&cityMotion.advanceSeason(sim.day,frac,reducedMotion.matches||!speed||photoOn())>=1&&to)season=to;const step=cityMotion.frame(now,reducedMotion.matches);for(const b of step.landed)scene.landBuilding(b);if(step.flipped.length||cityMotion.mixing)groundChunks.markChanges();if(step.gone.length||cityMotion.mixing)scene.updateObjects();}
 ambientFrame(dt);
 hud.hudFrame();
 if(born.size)scene.applyLight();
 if(groundChunks.pending)groundChunks.paintGround();
 groundChunks.rasterFrame();
});
// Light, weather and particles. The clock runs whenever the game is unpaused.
let clockText='';
function ambientFrame(dt:number){
 const tl=toolsUI.screenWorld(0,0),br=toolsUI.screenWorld(innerWidth,innerHeight),trees:{x:number;y:number;ginkgo:boolean}[]=[];
 if(camera.zoom>=.45)for(const b of ordered)if(b.kind==='tree'){const p=iso(b.x,b.y,city.elev(b.x,b.y));trees.push({x:p.x,y:p.y,ginkgo:b.color===3});}
 ambience.update(dt,speed>0,{world:{x0:tl.x,y0:tl.y,x1:br.x,y1:br.y},screen:{w:innerWidth,h:innerHeight},zoom:camera.zoom,season,trees,smokeSources:reducedMotion.matches||underground.on?undefined:scene.smokeSources});
 const l=ambience.light;tint=l.tint;night=vehicles.night=l.night;haze.update(ambience.mix);
 festive.frame(dt,speed>0,night,{w:innerWidth,h:innerHeight},reducedMotion.matches);vehicles.crowd=festive.festival?.4+.6*festLive():0;
 if((night>0)!==scene.litShown){scene.litShown=night>0;scene.updateObjects();}
 scene.applyLight();scene.paintWater(speed>0||ambience.posed?dt:0);scene.paintSky();
 sound.ambient({night,rain:ambience.mix.rain,traffic:speed?analysis?.traffic.commuters??0:0,running:speed>0});sound.soundtrack({time:ambience.time,night,rain:ambience.mix.rain,season,population:sim.pop});
 sound.soundscape({dt,camera,viewport:{w:innerWidth,h:innerHeight},buildings:ordered,movers:()=>vehicles.soundscapeMovers(),time:ambience.time,night,rain:ambience.mix.rain,season,running:speed>0});
 const text=`${night>.5?'☾':ambience.mix.rain>.5?'☂':ambience.mix.snow>.5?'❄':'☀'} ${clockLabel(ambience.time)} · ${SEASON_LABEL[season]} · ${WEATHER_LABEL[ambience.weather]}`;
 if(text!==clockText){clockText=text;$('#clock').textContent=text;}
}
// Diagnostics used by browser acceptance checks.
Object.defineProperty(window,'dreamcity',{get:()=>({renderer:app.renderer.name,buildings:city.buildings.size,visible:ordered.length,textures:cache.size,get textureBytes(){return cache.rgbaBytes;},camera:{...camera},frames:[...frames],mapSize:city.size,stress,tool,cars:vehicles.count,vans:vehicles.vans,trucks:vehicles.trucks,garbageTrucks:vehicles.garbageTrucks,buses:vehicles.buses,ferries:vehicles.ferries,trains:vehicles.trains,trams:vehicles.trams,metros:vehicles.metros,underground:underground.on,pathStats:vehicles.pathStats,sim:{...sim},
 planes:vehicles.planes,
 pedestrians:Object.freeze({child:scene.lifeWalkers().filter(w=>w.kind==='child').length,elder:scene.lifeWalkers().filter(w=>w.kind==='elder').length,adult:scene.lifeWalkers().filter(w=>w.kind==='adult').length}),
 pedestrianSpots:pedestrians.walkers.map(w=>Object.freeze({kind:w.kind,x:w.x,y:w.y})),
 counts:counts(city),chunks:groundChunks.stats,worker:{stepMs:workerStepMs,applyMs,snapshots,sentSeq:ledger.sentSeq,inFlight:ledger.inFlight},
 festival:festivalOn(sim.day)?.fest.id??null,festive:{pieces:festive.pieces,bursts:festive.bursts,sparks:festive.sparkCount,crowd:vehicles.crowd,reduced:reducedMotion.matches,chip:$('#fest').textContent},
 growth:{rising:born.size,puffs:growth.puffCount,flashes:growth.flashCount,sways:growth.swayCount,landings:growth.landings,flashed:growth.flashed,swayed:growth.swayed,maxLean:+growth.maxLean.toFixed(3),skipped:growth.skipped},cityMotion:cityMotion.snapshot(),treeSeason:(x:number,y:number)=>cityMotion.buildingSeason({x,y,kind:'tree'},season),tileSeason:(x:number,y:number)=>cityMotion.tileSeasonAt(x,y,season),roadShown:(x:number,y:number)=>cityMotion.roadAt(city,y*city.size+x),departingPose:(id:number)=>{const s=sprites.get(id),d=cityMotion.departing.get(id);return s&&d?{alpha:s.sprite.alpha,y:s.sprite.y,skew:s.sprite.skew.x,kind:d.building.kind}:null},celebration:{active:celeb.active,size:celeb.size,phase:celeb.phase,moving:celeb.moving,count:celeb.count,skipped:celeb.skipped,bursts:celeb.bursts,sparks:celeb.sparkCount,confetti:celeb.confettiCount,glow,flags:glow>0?[...sprites.values()].filter(s=>s.flag?.visible).length:0,albumDue:albumDue.length,still:stillWhy},photo:photoState(),album:{...albumState(),shots:albumShots,ms:albumMs},season,time:ambience.time,night,tint,weather:ambience.weather,weatherMix:{...ambience.mix},muted:sound.muted,volume:sound.volume,soundscape:sound.soundscapeState,persist:persistState,lit:[...sprites.values()].filter(s=>s.lit).length,
 panKeys:input.panKeys.size,xray:{held:input.xray,faded:scene.xrayFaded},transitions:{buildings:scene.activeFades,ground:groundChunks.activeFades},layerTransition:{displayed:layerFade.displayed,target:layerFade.target,alpha:layerFade.alpha,dim:layerFade.dim},
 // Test hooks for acceptance checks: jump the visual clock or force a season repaint.
 ...(E2E?{ready:startupReady,nightFx:{ripples:waterFxLayer.visible?waterFxLayer.context.instructions.length:0,smoke:ambience.smokeCount},setTransitionMs,seekSeason:(p:number)=>{const to=cityMotion.mix?.to;cityMotion.seek(p);if(p>=1&&to)season=to;changed();},setDayMs:(ms:readonly number[])=>link.setDayMs(ms),vehicleSpots:vehicles.followSubjects.map(({x,y,kind})=>({x,y,kind})),
  skylineRoof:(x:number,y:number)=>{const b=city.at(x,y),s=b&&sprites.get(b.id);return b&&s?{shown:scene.depthItems.find(i=>i.building.id===b.id)?.building.floors,saved:b.floors}:null;},
  sampleHouseAppearance:(id:number,age:number)=>{const t0=born.get(id),s=sprites.get(id);if(t0===undefined||!s||city.buildings.get(id)?.kind!=='home')return null;
   scene.applyLight(t0+age);app.render();return {x:s.sprite.x,y:s.sprite.y,scale:s.sprite.scale.x};},
  sampleTreeSway:(x:number,y:number,ages:readonly number[])=>{const b=city.at(x,y);if(reducedMotion.matches||b?.kind!=='tree'||!sprites.has(b.id))return [];
   const now=performance.now();growth.plant(b.id,now);
   return ages.map(age=>{scene.applyLight(now+age*1000);return sprites.get(b.id)!.sprite.skew.x;});},
  occlusionFixture:async(size:4|6|8,depth:2|3|4|6|8=size)=>{
   if(![4,6,8].includes(size))throw new Error('Expected a 4×4, 6×6 or 8×8 square');
   const {occlusionFixture}=await import('./occlusion-fixture');
   const fixture=occlusionFixture(size,depth);cityId=null;cityUI.setSpeed(0);cityUI.replaceCity(fixture.city,freshSim(fixture.city));
   occlusionTraffic={...fixture.traffic,transitPlan:fixture.transit};ambience.hold(.5,'clear');
   const p=iso(120+size/2,120+depth/2);finishCamera('takeover');camera={...camera,x:innerWidth/2-p.x,y:innerHeight/2-p.y,zoom:1};render();
  },occlusionNight:(on:boolean)=>ambience.hold(on ? .02 : .5,'clear'),
  occlusionWalkers:()=>vehicles.walkers.map(w=>({x:w.x,y:w.y}))} :{}),
 setTime:(t:number)=>{ambience.clock=Math.floor(ambience.clock/DAY_SECONDS)*DAY_SECONDS+t*DAY_SECONDS;},setDay:(d:number)=>{edit({t:'day',day:d});const next=seasonOf(d);if(next!==season){cityMotion.beginSeason(season,next,d,reducedMotion.matches||!speed||photoOn());if(!cityMotion.mixing)season=next;}changed();},setWeather:(w:Weather|null)=>{ambience.forced=w;},undo:toolsUI.undoLast,undoDepth:()=>ledger.depth,
 // Centre the camera on a tile at a zoom (benchmarks).
 party:(size:CelebSize)=>{party(size);return celeb.active;},
 // Growth touches on demand (perf / harness): the first n visible buildings rise again, and up to `trees` visible trees sway. Picture only.
 regrow:(n:number,trees=0)=>{if(reducedMotion.matches)return 0;const now=performance.now();let k=0,t=0;for(const b of ordered){if(k<n&&b.kind!=='tree'){born.set(b.id,now);landed.delete(b.id);k++;}else if(t<trees&&b.kind==='tree'){growth.plant(b.id,now);t++;}}return k+t;},
 albumNow:()=>{const r=albumShot();return {bytes:r?dataBytes(r.image):0,ms:albumMs};},
 // Send an edit as a front end would (#84 checks): main thread and worker each judge it with applyEdit, like any tool's edit.
 act:(e:Edit)=>{const r=toolsUI.act(e);changed();refreshUnlocks();return r;},
 setMilestone:(level:number)=>{edit({t:'milestone',level});refreshUnlocks();},
 look:(x:number,y:number,zoom:number)=>{finishCamera('takeover');const p=iso(x,y,surfaceElev(city,x,y));camera={...camera,x:innerWidth/2-p.x*zoom,y:innerHeight/2-p.y*zoom,zoom};render();},locate:(spot:Spot,what='定位')=>locate(spot,what),get cameraMotion(){return motion.snapshot();},
 // Browser regression tests (#11): where a tile's centre is on screen, what is on a tile, and which buildings exist — read-only, the tests still act through the real UI.
 screenOf:(x:number,y:number)=>{const p=iso(x+.5,y+.5,surfaceElev(city,x+.5,y+.5));return {x:camera.x+p.x*camera.zoom,y:camera.y+p.y*camera.zoom};},
 tile:(x:number,y:number)=>{const b=city.at(x,y);return {road:city.road(x,y),level:city.level(x,y),zone:city.zones[y*city.size+x],building:city.cells[y*city.size+x],kind:b?.kind,variant:b?.variant,water:city.water(x,y),step:city.step(x,y),terrain:city.terrain[y*city.size+x],open:city.isOpen(x,y),...(b&&housesPeople(ZONE_OF[b.kind])?{wealth:wealthTierOf(b),savings:analysis?.econ?.homes.get(b.id)?.savings??city.savingsOf(b.id)}:{})};},
 land:()=>({preset:city.land?.preset??null,water:city.terrain.reduce((a,v)=>a+(v===WATER?1:0),0),terrace:city.terrain.reduce((a,v)=>a+(v>=TERRACE1?1:0),0),open:[...city.open],expandView}),
 hints:hud.hints,
 list:()=>[...city.buildings.values()].map(b=>({id:b.id,x:b.x,y:b.y,w:b.w,d:b.d,kind:b.kind,...(b.wild?{wild:true}:{}),...(housesPeople(ZONE_OF[b.kind])?{wealth:wealthTierOf(b)}:{})}))})});
loadWorker();groundChunks.resetChunks();cityUI.setSpeed(1);refreshUnlocks();home();toolsUI.selectTool('select');toolsUI.setLayer('none');
// Start: carry old saves over once, then go straight back to the most recent city. A first visit asks for a name. Someone who
// already played without any saved city keeps the demo shown, now kept as a city of its own; a city that will not load opens
// the list with the reason.
(async()=>{const seq=ledger.loadSeq;let list:CityMeta[]=[];
 try{list=await migrateLegacy(saveStore,cityUI.newId);}catch(e){if(ledger.loadSeq!==seq)return;fail(zh`读取城市列表失败：${saveErrorText(e)}。`);}
 if(ledger.loadSeq!==seq)return;
 if(!localStorage.getItem('dreamcity.welcomed'))return cityUI.openCities();
 const last=list[0];
 if(!last){cityId=cityUI.newId();edit({t:'rename',name:cityUI.DEMO_NAME});saves.autoSave();return;}
 try{const g=await saveStore.getCity(last.id);if(ledger.loadSeq!==seq)return;if(g)return cityUI.resumeCity(g,last.id);}
 catch(e){if(ledger.loadSeq!==seq)return;return cityUI.openCities(zh`读取「${last.name}」失败：${saveErrorText(e)}。`);}
 cityUI.openCities();})().finally(()=>{startupReady=true;});
