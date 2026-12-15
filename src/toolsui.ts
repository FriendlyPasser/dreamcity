import { zh, LOCALE } from './i18n';
import { Application, Container, Graphics, Text } from 'pixi.js';
import { setIndRate, setMaster, setResRate, type IndTaxKey } from './taxes';
import type { WealthTier } from './core';
import { canExpand, expandPrice, expandLeft, blockInfo, openCount } from './terrain';
import { project, screenL, type Camera } from './camera';
import type { DepthItem } from './depth';
import { BLOCK, City, lPath, yuan, type Building, type Point, type Zone, type ServiceKind } from './core';
import { INK } from './art';
import { effectiveCoverage, roadDistance, serviceBudget, ROAD_REACH, type SimState, type AnalysisView } from './sim';
import { clampCell as clampTo, rect, roadPlan as planRoad, serviceSpot as spotFor, serviceAnchor, facilityInfo, UNDOABLE, type Edit, type EditResult, type Facility } from './edits';
import { isLandmark, LANDMARKS } from './landmarks';
import { serviceOf, isLarge, largeOf, LARGE_KINDS } from './large';
import { isWaste } from './garbage';
import { isIncidentKind } from './incidents';
import { RESPONSE_LABEL } from './incidentlabels';
import { libraryLayer, CLEAN_KINDS, CULTURE_KINDS, isClean, isCulture } from './neighborhood';
import { isPassenger } from './tourism';
import { isFreight, FREIGHT_KINDS } from './freight';
import type { AckOutcome, EditAck, UndoEntry } from './confirm';
import { stopCostTag, tramStopCostTag, roadCostTag, zoneCostTag, eraseCostTag, serviceCostTag, treeCostTag, servicePreview, facilityHint, freightHint, passengerHint } from './inspect';
import { openServices } from './serviceui';
import { openLedger, focusTreasury } from './ledgerui';
import { canInstall, installmentPart, installmentTotal, INSTALLMENT_MONTHS, INSTALLMENT_MARKUP } from './installments';
import { type Funding, type FundingKey } from './funding';
import { type Size as CelebSize } from './celebrate';
import { Growth } from './growth';
import { METRO_TOOLS, UndergroundView, metroHint, metroStationCostTag, tunnelCostTag } from './metroui';
import { GroundChunks, type CoveragePreview } from './ground';
import { Vehicles } from './vehicles';
import { ROAD_LEVELS, type RoadLevel } from './roads';
import { screenWorld as pickWorld, cell as pickCell, hitBuilding as pickBuilding, mapPoint } from './input';
import { eyedropperTarget } from './eyedropper';
import { Sound } from './audio';
import { MILESTONES, canUse, unlockLevel } from './progress';
import { TOOL_INFO, DENSITIES, INDUSTRIES, GREENS, ZONE_COLOR, LAYERS, BAD_HIGH, type Tool, type Layer } from './tools';
import { expandRule, roadPlanRule } from './challenges';
import { toggleStop, draftLine, draftPlan, draftText, lineListHtml, laneCostTag, trackCostTag, transitLegendHtml, transitInspectHint, emptyLineAt, inspectionHtml, CATCHMENT_INK, type Draft, type TransitMode } from './transitui';
import { emptyLine, inspectLine } from './transitinspect';
import { lanePlan, trackPlan, LANE_LEVEL, isTrackRoad, MODES } from './transit';
import type { LinePlan } from './transit';
import { fadeIn, morphHeight } from './motion';
import type { EditLedger } from './confirm';

export const facilityGroup=(k:Facility)=>isWaste(k)?'garbage':isCulture(k)?'culture':isClean(k)?'energy':'services';

type ToolsUIView={
 resZone:Zone;
 indZone:Zone;
 roadLevel:RoadLevel;
 green:number;
 readonly underground:UndergroundView;
 readonly TRAM_MODES:TransitMode[];
 transitMode:TransitMode;
 draft:Draft | null;
 draftP:LinePlan | null;
 layerBeforeTransit:Layer;
 payInParts:boolean;
 readonly sound:Sound;
 readonly app:Application;
 readonly overlay:Graphics;
 readonly overlayLayer:Container;
 readonly vehicles:Vehicles;
 readonly reducedMotion:MediaQueryList;
 readonly growth:Growth;
 readonly sim:SimState;
 expandView:boolean;
 readonly city:City;
 tool:Tool;
 readonly hover:Point | null;
 serviceKind:Facility;
 layer:Layer;
 readonly analysis:AnalysisView | null;
 layerBeforeService:Layer;
 coveragePreview:CoveragePreview;
 previewKey:string;
 previewChunks:Set<number>;
 selectedId:number | null;
 readonly pointer:{ x: number; y: number; };
 readonly camera:Camera;
 readonly depthItems:readonly DepthItem[];
 readonly ledger:EditLedger;
 readonly cityVersion:number;
 readonly groundChunks:ReturnType<typeof GroundChunks>;
};
type ToolsUIActions={
 zoneFor:(t: Tool) => Zone | undefined;
 edit:(e: Edit, undoing?: UndoEntry | undefined) => EditResult;
 status:(s: string) => void;
 dismissStatus:(s: string) => void;
 fail:(s: string) => void;
 closeDrawers:() => void;
 party:(size: CelebSize) => void;
 updateHud:() => void;
 updateGuide:() => void;
 changed:() => void;
 mapChanged:() => void;
 hideBuildingCard:() => void;
 render:() => void;
 askChoice:(title: string, body: string, choices: [string, string, (boolean | undefined)?][]) => Promise<string>;
};
export function ToolsUI(view:ToolsUIView,actions:ToolsUIActions){
 const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
 const screenWorld=(x:number,y:number)=>pickWorld(view.camera,x,y);
 const flatPick=()=>view.expandView||(view.underground.on&&view.tool==='transit'&&(view.transitMode==='tunnel'||view.transitMode==='metrostation'||view.transitMode==='line'));
 const cell=(x:number,y:number)=>pickCell(view.camera,x,y,flatPick()?undefined:view.city);
 const clampCell=(p:Point)=>clampTo(view.city,p);
 const hitBuilding=(x:number,y:number)=>{const b=pickBuilding(view.camera,view.depthItems,x,y,view.city);return b?view.city.buildings.get(b.id):undefined;};
 let eyedropper=false;
 function setEyedropper(on:boolean){
  if(eyedropper===on)return;
  eyedropper=on;
  const hint=zh('吸管：点击要拾取的道路、建筑或设施。');
  if(on)actions.status(hint);
  else actions.dismissStatus(hint);
  view.app.canvas.style.cursor=on||view.tool!=='select'?'crosshair':'grab';
  paintHover();
 }
 function pickTool(screen:Point){
  const {camera,underground}=view,{x,y}=screen;
  const under=underground.on?eyedropperTarget(view.city,view.sim,mapPoint(camera,x,y),undefined,true):undefined;
  const target=under&&typeof under==='object'&&under.tool==='transit'&&(under.mode==='tunnel'||under.mode==='metrostation')
   ?under
   :eyedropperTarget(view.city,view.sim,mapPoint(camera,x,y,view.city),hitBuilding(x,y),false);
  setEyedropper(false);
  if(target==='locked'){actions.status(zh('吸管：尚未解锁。'));return;}
  if(!target){actions.status(zh('吸管：这里没有可拾取的建造工具。'));return;}
  if(target.tool==='road')view.roadLevel=target.level;
  if(target.tool==='transit')view.transitMode=target.mode;
  if(target.tool==='zoneR')view.resZone=target.zone;
  if(target.tool==='zoneI')view.indZone=target.zone;
  if(target.tool==='service')view.serviceKind=target.kind;
  selectTool(target.tool);
  actions.hideBuildingCard();
 }
 // --- Tools -----------------------------------------------------------------
 const roadPlan=(a:Point,b:Point)=>planRoad(view.city,view.sim.money,a,b,view.roadLevel);
 const placementSim=()=>view.payInParts&&canInstall(view.sim,placementCost())?{...view.sim,money:Math.max(view.sim.money,placementCost())}:view.sim;
 const serviceSpot=(p:Point)=>spotFor(view.city,placementSim(),view.serviceKind,p);
 const serviceAt=(p:Point)=>serviceAnchor(view.city,placementSim(),view.serviceKind,p);
 function placementCost(){return view.tool==='service'?facilityInfo(view.serviceKind).cost:view.tool==='transit'&&view.transitMode==='metrostation'?MODES.metro.stopCost:0;}
 function updateInstallmentOption(){
  const cost=placementCost(),available=canInstall(view.sim,cost);
  $('#installment-option').hidden=!available;
  $('#installment-price').textContent=zh`分 ${INSTALLMENT_MONTHS} 个月付 · 每月约 ${yuan(installmentPart({remaining:installmentTotal(cost),monthsLeft:INSTALLMENT_MONTHS}))} · 总价 ${yuan(installmentTotal(cost))}（含 ${INSTALLMENT_MARKUP*100}%）`;
  ($('#installment-toggle') as HTMLInputElement).checked=view.payInParts;
 }
 $('#installment-toggle').onchange=()=>{view.payInParts=($('#installment-toggle') as HTMLInputElement).checked;paintHover();};
 // Undo stack: cell-level records (see edits.ts). Undo is sent to the worker as an ordinary edit, so time keeps running
 // and untouched lots are never rolled back.
 // The records live in the ledger and come from the worker's acks, so they always describe the authoritative city.
 function undoLast(){
  if(!view.ledger.requestUndo())return;
  const {entry,dropped}=view.ledger.takeUndo(),gone=dropped?zh`已放弃无法撤销的「${dropped.rec.label}」`:'';
  if(!entry){actions.status(gone?zh`${gone}，没有更早的操作可撤销。`:zh('没有可撤销的操作。'));return;}
  if(gone)actions.status(zh`${gone}，正在撤销上一步${entry.rec.label}…`);
  applyHistory('undo',entry);
 }
 function redoLast(){
  if(!view.ledger.requestRedo())return;
  const entry=view.ledger.takeRedo();
  if(!entry){actions.status(zh('没有可重做的操作。'));return;}
  applyHistory('redo',entry);
 }
 function applyHistory(t:'undo'|'redo',entry:UndoEntry){
  const r=actions.edit({t,rec:entry.rec},entry);
  if(r.ok){if(t==='undo')view.sound.demolish();else playSound(r);actions.hideBuildingCard();view.selectedId=null;view.previewKey='';actions.mapChanged();}
 }
 const playSound=(r:EditResult)=>{if(r.sound==='road')view.sound.road(r.n!);else if(r.sound)view.sound[r.sound]();};
 // Apply an edit locally (instant picture and sound) and in the worker. A local refusal is shown at once; success is announced
 // when the worker confirms it (onAck).
 function act(e:Edit){const r=actions.edit(e);if(!r.ok&&r.msg)actions.status(r.msg);playSound(r);if(r.ok&&e.t==='service'&&isLandmark(e.kind))actions.party('small');if(r.ok&&e.t==='tree'&&e.decor===undefined&&!view.reducedMotion.matches){const t=view.city.at(e.p.x,e.p.y);if(t?.kind==='tree')view.growth.plant(t.id,performance.now());}if(r.ok){actions.hideBuildingCard();view.selectedId=null;}return r;}
 // The worker's verdict on an edit. Where it differs from the prediction, the next snapshot repairs the mirror; here the player
 // is told. A refused undo keeps its record (back in its old place) with the reason.
 function onAck(a:EditAck){const o=view.ledger.ack(a);if(o.kind!=='stale')reportAck(o);for(let n=view.ledger.releaseUndos();n>0;n--)undoLast();for(let n=view.ledger.releaseRedos();n>0;n--)redoLast();}
 function reportAck(o:Exclude<AckOutcome,{kind:'stale'}>){
  const {edit:e,result:r,predicted:p}=o;
  if(e.t==='undo'){
   if(o.kind==='confirmed'){actions.status(r.msg??'');if(!p.ok){view.sound.demolish();actions.hideBuildingCard();}}
   else actions.fail(zh`${r.msg??zh('无法撤销。')}记录已保留，再按 Ctrl+Z 会放弃这一条、撤销更早的一步。`);
   return;
  }
  if(e.t==='redo'){
   if(o.kind==='confirmed'){actions.status(r.msg??'');if(!p.ok){playSound(r);actions.hideBuildingCard();}}
   else actions.fail(r.msg??zh('无法重做。'));
   return;
  }
  // Edits made with act() are announced here. Buying land is the one of them that is not undoable; the other non-undoable
  // edits (rename, street, …) announce themselves or stay silent.
  if(!UNDOABLE.has(e.t)&&e.t!=='expand')return;
  if(o.kind==='confirmed'){if(r.msg)actions.status(r.msg);if(!p.ok)playSound(r);}
  else if(p.ok)actions.fail(zh`没有成功：${r.msg??zh('那里在这之前已经变了。')}`);
 }
 const LAYER_LEGEND:Partial<Record<Layer,{low:string;high:string;note:string}>>={
  age:{low:zh('老人多'),high:zh('儿童多'),note:zh('年龄结构')},
  wealth:{low:zh('拮据'),high:zh('宽裕'),note:zh('人均积蓄')},
  garbage:{low:zh('干净'),high:zh('积存'),note:zh('楼前未收走的垃圾 · 越高越需要收运')},
  health:{low:zh('欠佳'),high:zh('健康'),note:zh('住宅健康度 · 医疗、公园、污染与噪音')},
 };
 const layerPicker=$<HTMLSelectElement>('#layer-picker');
 const layerReturn=$<HTMLButtonElement>('#layer-return');
 layerPicker.onchange=()=>{view.sound.click();clearServicePreview();setLayer(layerPicker.value as Layer,true);};
 layerReturn.onkeydown=e=>{if(e.code==='Space')e.stopPropagation();};
 layerReturn.onclick=()=>{
  const focusTarget=document.querySelector<HTMLButtonElement>(`[data-info="layer:${view.layer}"]`)??$(`[data-tool="${view.tool}"]`);
  view.sound.click();clearServicePreview();setLayer('none');focusTarget.focus({preventScroll:true});
 };
 function setLayer(next:Layer,announce=false){view.layer=next;document.querySelectorAll<HTMLElement>('.info-btn').forEach(b=>{const on=b.dataset.info===`layer:${next}`;b.classList.toggle('active',on);if(b.hasAttribute('aria-pressed'))b.setAttribute('aria-pressed',String(on));});
  const leg=isIncidentKind(next)?{low:zh('较慢'),high:zh('较快'),note:RESPONSE_LABEL[next]}:LAYER_LEGEND[next]??{low:zh('低'),high:zh('高'),note:next==='none'?'':BAD_HIGH.has(next)?zh('偏高更差'):zh('偏高更好')};
  $('#layer-legend-low').textContent=leg.low;
  $('#layer-legend-high').textContent=leg.high;
  $('#layer-legend-note').textContent=leg.note;
  const name=LAYERS.find(([k])=>k===next)?.[1]??next;
  $('#layer-legend-name').textContent=name;$('#layer-legend').hidden=next==='none';layerPicker.value=next;
  $<HTMLElement>('.layer-scale').hidden=next==='transit'||next==='workAccess';
  $('#transit-legend').hidden=next!=='transit';
  $('#work-access-legend').hidden=next!=='workAccess';
  if(next==='transit')$('#transit-legend').innerHTML=transitLegendHtml()+transitInspectHint();
  if(announce&&next!=='none')actions.status(zh`信息图层：${name}`);
  // Invalidate chunk info paint cache.
  view.groundChunks.invalidateInfo();actions.render();
 }
 // #78: the 标准 / 大型 switch shows one size of facility tiles (landmarks under both). Switching it carries the selection over
 // to the same service's other size; selecting a facility of the other size flips the switch.
 let serviceSize:'small'|'large'='small';
 const largeFacilitiesAvailable=()=>LARGE_KINDS.some(k=>canUse(view.sim,k))||FREIGHT_KINDS.some(k=>canUse(view.sim,k));
 function paintFacilityGroups(){
  const group=facilityGroup(view.serviceKind);
  $<HTMLElement>('.svc-size').hidden=group!=='services'||!largeFacilitiesAvailable();
  document.querySelectorAll<HTMLButtonElement>('[data-facility-group]').forEach(b=>{const on=b.dataset.facilityGroup===group;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
  document.querySelectorAll<HTMLButtonElement>('[data-size]').forEach(b=>{const on=b.dataset.size===serviceSize;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
  document.querySelectorAll<HTMLButtonElement>('#services [data-service]').forEach(b=>{
   const k=b.dataset.service as Facility,on=k===view.serviceKind;
   b.hidden=facilityGroup(k)!==group||(group==='services'&&!isLandmark(k)&&((k==='university'||isLarge(k)||isFreight(k)||isPassenger(k))!==(serviceSize==='large')));
   b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));
  });
 }
 function selectSize(z:'small'|'large'){
  serviceSize=z;
  const base=serviceOf(view.serviceKind)??(view.serviceKind==='library'&&z==='large'?'school':undefined);
  if(base)selectService(z==='large'?(largeOf(base)??'utility'):base);
  else if((view.serviceKind==='university'||isFreight(view.serviceKind)||isPassenger(view.serviceKind))&&z==='small')selectService('utility');
  else paintFacilityGroups();
 }
 function setHint(text:string,full=''){const h=$('#tool-hint');h.textContent=text;if(full)h.title=full;else h.removeAttribute('title');}
 function selectService(k:Facility){
  view.serviceKind=k;
  const base=serviceOf(k);
  if(k==='university'||isLarge(k)||isFreight(k)||isPassenger(k))serviceSize='large';
  else if(base)serviceSize='small';
  paintFacilityGroups();
  setHint(isLandmark(k)?zh`${LANDMARKS[k].label} · 3×3 · 临街 · 每城一座 · 周边 ${LANDMARKS[k].reach} 格地价、满意度 ↑ · ¥${LANDMARKS[k].cost.toLocaleString(LOCALE)}`:isPassenger(k)?passengerHint(k):isFreight(k)?freightHint(k):facilityHint(k,serviceBudget(view.sim,base??(isWaste(k)?'garbage':k==='university'||k==='nursery'||k==='library'?'school':isCulture(k)?'park':'utility')),!!view.sim.free),facilityInfo(k).desc);
  if(view.tool==='service'){setLayer(k==='library'?'library':k==='highschool'?'highschool':isCulture(k)?'happiness':isFreight(k)?'traffic':base&&base!=='utility'?base:'none');updateServicePreview();}
  paintHover();
 }
 function selectDensity(z:Zone){view.resZone=z;document.querySelectorAll<HTMLButtonElement>('[data-density]').forEach(b=>{const on=Number(b.dataset.density)===z;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
  const [,n,line,d]=DENSITIES.find(([k])=>k===z)!;setHint(`${n} · ${line}`,d);paintHover();}
 function selectIndustry(z:Zone){view.indZone=z;document.querySelectorAll<HTMLButtonElement>('[data-industry]').forEach(b=>{const on=Number(b.dataset.industry)===z;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
  const [,n,line,d]=INDUSTRIES.find(([k])=>k===z)!;setHint(`${n} · ${line}`,d);paintHover();}
 // The 道路 tool lays one of three road levels (#57); dragging over a road of another level rebuilds it, paying only the difference.
 function selectGreen(v:number){view.green=v;document.querySelectorAll<HTMLButtonElement>('[data-green]').forEach(b=>{const on=Number(b.dataset.green)===v;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
  const [,n,line,d]=GREENS.find(([k])=>k===v)!;setHint(`${n} · ${line}`,d);paintHover();}
 function selectRoadLevel(l:RoadLevel){view.roadLevel=l;document.querySelectorAll<HTMLButtonElement>('[data-road-level]').forEach(b=>{const on=Number(b.dataset.roadLevel)===l;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
  const r=ROAD_LEVELS[l];setHint(zh`${r.name} · ${r.short} · ¥${r.cost}/格`,zh`${r.desc}。拖过已有道路可升级或降级，只收差价。`);paintHover();}
 document.querySelectorAll<HTMLButtonElement>('[data-road-level]').forEach(b=>b.onclick=()=>{view.sound.click();selectRoadLevel(Number(b.dataset.roadLevel) as RoadLevel);if(view.tool!=='road')selectTool('road');});
 // 公交 (#57). 建站: click a roadside tile. 线路: click stops in order (again to take one out), then 开通 / 保存.
 function setUnderground(){view.vehicles.underground=view.underground.on;$('#underground').setAttribute('aria-pressed',String(view.underground.on));actions.render();}
 $('#underground').onclick=()=>{view.sound.click();view.underground.toggle();setUnderground();};
 function selectTransitMode(m:TransitMode){view.underground.tool(METRO_TOOLS.has(m));view.transitMode=m;if(m!=='line'&&m!=='ferry'){view.draft=null;view.draftP=null;}else if(m==='ferry'&&view.draft?.mode!=='ferry'){view.draft=null;view.draftP=null;}document.querySelectorAll<HTMLButtonElement>('[data-transit]').forEach(b=>{const on=b.dataset.transit===m;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
  const open=canUse(view.sim,'bus'),tramOpen=canUse(view.sim,'tram');setHint(metroHint(m,view.sim)??(!open?zh`公交在居民达到 ${MILESTONES[unlockLevel('bus')].pop} 人（小镇）时解锁`:view.TRAM_MODES.includes(m)&&!tramOpen?zh`路面电车在居民达到 ${MILESTONES[unlockLevel('tram')].pop} 人（街区）时解锁`:m==='ferry'&&!canUse(view.sim,'ferry')?zh`渡轮在居民达到 ${MILESTONES[unlockLevel('ferry')].pop} 人（河港）时解锁`:m==='ferry'?zh('依次点击客运码头连成渡轮线路，再点「开通」 · 水路相连即可，无需桥梁'):m==='track'?zh('在街道、大道或步行商店街上拖动，铺电车轨道 · 不另占地，小路太窄铺不了 · 拖过已有的轨道可以拆掉'):m==='tramstop'?zh('点击铺了轨道的路边一格空地建电车站 · 电车每趟载 120 人，不怕堵车'):m==='stop'?zh('点击路边的一格空地建公交站 · 住在站点 4 格路程内的居民可以步行去坐车'):m==='lane'?zh('在大道上拖动，画出公交专用道 · 公交走这里不堵车，小汽车容量减半 · 拖过已有的专用道可以撤掉'):zh('依次点击公交站、电车站、地铁站或客运码头连成线路（一条线只走一种车），再点一次可去掉；选好后点「开通」')));setUnderground();renderLines();paintHover();}
 function setDraft(d:Draft|null){view.draft=d;view.draftP=d&&d.stops.length>=2?draftPlan(view.city,d,view.sim.lines,view.sim.nextLine,view.sim.budget,view.sim.tracks,view.sim.tunnels):null;renderLines();paintHover();}
 let linesHtml='';
 let inspected: number | null = null, inspectedCity = view.city, inspectionAnalysis: AnalysisView | null = null, inspectionVersion = -1, paintedLine: number | null = null, inspectionFacing = view.camera.facing;
 const catchment = new Graphics(), stopLabels = new Container();
 view.overlayLayer.addChildAt(catchment,0);view.overlayLayer.addChild(stopLabels);
 const inspectionPanel = $('#line-inspection'), inspectionDetail = $('#line-inspection-detail');
 const diagnosis = $<HTMLDetailsElement>('#line-diagnosis'), diagnosisDetails = $('#line-diagnosis-details');
 function updateInspection(){
  if(inspectedCity!==view.city||view.layer!=='transit'){inspectedCity=view.city;inspected=null;}
  const a=view.analysis, k=inspected!==null&&a?emptyLine(a.transit.plan,a.transit.riders,inspected):-1;
  if(a&&k<0)inspected=null;
  const on=k>=0&&!view.expandView;
  inspectionPanel.hidden=!on;$('#transit-legend').hidden=on||view.layer!=='transit';
  catchment.visible=stopLabels.visible=on;
  if(!on){diagnosis.open=false;paintedLine=null;return;}
  if(paintedLine===inspected&&inspectionAnalysis===a&&inspectionVersion===view.cityVersion&&inspectionFacing===view.camera.facing)return;
  if(paintedLine!==inspected)diagnosis.open=false;
  paintedLine=inspected;inspectionAnalysis=a;inspectionVersion=view.cityVersion;inspectionFacing=view.camera.facing;
  const city=view.city, n=city.size, data=inspectLine(city,a!.transit.plan,k,a!.traffic,ROAD_REACH,a!.coverage.utility,view.sim.day,view.sim.lines.find(l=>l.id===inspected));
  const {summary,details}=inspectionHtml(data);
  if(inspectionDetail.innerHTML!==summary)inspectionDetail.innerHTML=summary;
  if(diagnosisDetails.innerHTML!==details)diagnosisDetails.innerHTML=details;
  catchment.clear();
  for(const label of stopLabels.removeChildren())label.destroy();
  const iso=project(inspectionFacing),diamond=(x:number,y:number,w:number,d:number)=>[iso(x,y),iso(x+w,y),iso(x+w,y+d),iso(x,y+d)].flatMap(p=>[p.x,p.y]);
  for(const [i,[,distance]] of data.line.near)catchment.poly(diamond(i%n,(i/n)|0,1,1)).fill({color:CATCHMENT_INK.road,alpha:.65-.3*distance/data.line.mode.walkReach});
  for(const {b,home,work} of data.buildings){const outline=diamond(b.x,b.y,b.w,b.d);catchment.poly(outline).stroke({color:0xfff9ec,width:5}).poly(outline).stroke({color:home&&work?CATCHMENT_INK.both:home?CATCHMENT_INK.home:CATCHMENT_INK.work,width:3});}
  const path=data.line.path.flatMap(i=>{const p=iso(i%n+.5,Math.floor(i/n)+.5);return [p.x,p.y];});
  if(path.length>=4)catchment.poly(path,false).stroke({color:0xfff9ec,width:5,cap:'round',join:'round'}).poly(path,false).stroke({color:0x374e59,width:2.5,cap:'round',join:'round'});
  data.line.stops.forEach((id,index)=>{
   const b=city.buildings.get(id);if(!b)return;
   const p=iso(b.x+b.w/2,b.y+b.d/2), y=p.y-13;
   catchment.circle(p.x,y,10).fill(0x374e59).stroke({color:0xfff9ec,width:2});
   const label=new Text({text:String(index+1),style:{fontFamily:'sans-serif',fontSize:12,fontWeight:'bold',fill:0xffffff}});
   label.anchor.set(.5);label.position.set(p.x,y);stopLabels.addChild(label);
  });
 }
 function inspectAt(tile:Point,building?:Building){
  const a=view.analysis;if(view.layer!=='transit'||!a)return false;
  const id=emptyLineAt(a.transit.plan,a.transit.riders,view.city.inside(tile.x,tile.y)?tile.y*view.city.size+tile.x:-1,building?.id,inspected,view.underground.on);
  inspected=id;paintHover();return id!==null;
 }
 $('#line-inspection-close').onclick=()=>{inspected=null;paintHover();};
 function renderLines(){const html=lineListHtml(view.sim.lines,view.analysis?.transit.plan??null,view.analysis?.transit.riders??null);if(html!==linesHtml){linesHtml=html;$('#line-list').innerHTML=html;}
  $('#line-draft').hidden=!view.draft;$('#line-draft-text').textContent=draftText(view.draft,view.draftP);$('#line-save').textContent=view.draft?.id?zh('保存'):zh('开通');$<HTMLButtonElement>('#line-save').disabled=!view.draftP?.ok;}
 function transitClick(c:Point,sx:number,sy:number){
  if(view.transitMode==='metrostation'){act({t:'stop',p:c,mode:'metro',installments:view.payInParts&&canInstall(view.sim,placementCost())});return;}
  if(view.transitMode==='stop'){act({t:'stop',p:c});return;}
  if(view.transitMode==='tramstop'){act({t:'stop',p:c,mode:'tram'});return;}
  const b=[hitBuilding(sx,sy),view.city.at(c.x,c.y)].find(o=>o?.kind==='stop'||o?.kind==='tramstop'||o?.kind==='pier'||o?.kind==='metrostation');
  if(!b){actions.status(zh('点击公交站、电车站、地铁站或客运码头把它加入线路。'));return;}
  // A line is one mode (#108 step 2): its first stop decides; a stop of the other kind is refused, gently.
  const mode=b.kind==='metrostation'?'metro':b.kind==='pier'?'ferry':b.kind==='tramstop'?'tram':'bus',cur=view.draft?.stops.length?(view.draft.mode??'bus'):view.transitMode==='ferry'?'ferry':null;
  if(cur!==null&&cur!==mode){actions.status(zh('一条线路只能连接同一种站点；渡轮请连接客运码头。'));return;}
  if(!canUse(view.sim,mode)){actions.status(zh`${mode==='metro'?zh('地铁'):mode==='ferry'?zh('渡轮'):mode==='tram'?zh('电车'):zh('公交')}线路在居民达到 ${MILESTONES[unlockLevel(mode)].pop} 人时解锁。`);return;}
  const next=toggleStop(view.draft,b.id);if(!view.draft?.id){if(mode!=='bus')next.mode=mode;else delete next.mode;}
  setDraft(next);
 }
 function paintTransitHover(tile:(x:number,y:number,c:number,a?:number)=>void){
  if(view.draftP?.ok)for(const i of view.draftP.path)tile(i%view.city.size,(i/view.city.size)|0,draftLine(view.draft!,view.sim.lines,view.sim.nextLine).color,.55);
  if(view.draft)for(const id of view.draft.stops){const b=view.city.buildings.get(id);if(b)tile(b.x,b.y,0x2f7a62,.7);}
  if(!view.hover)return;
  const auster=!view.sim.free&&view.sim.austerity.active;
  if(view.transitMode==='metrostation'||view.transitMode==='tunnel'){const [a,b]=drag?screenL(clampCell(drag.start),clampCell(drag.end),view.camera.facing):[view.hover,view.hover],station=view.transitMode==='metrostation',tag=station?metroStationCostTag(view.city,placementSim(),view.hover):tunnelCostTag(view.city,view.sim,a,b);for(const p of station?[view.hover,{x:view.hover.x+1,y:view.hover.y},{x:view.hover.x,y:view.hover.y+1},{x:view.hover.x+1,y:view.hover.y+1}]:lPath(a,b))tile(p.x,p.y,tag.bad?0xdf9696:0x9c88d6,.55);showCostTag(tag);return;}
  if(view.transitMode==='stop'){const tag=stopCostTag(view.city,view.sim,view.hover);tile(view.hover.x,view.hover.y,tag.bad?0xdf9696:0x82b5a1,.55);showCostTag(tag);return;}
  if(view.transitMode==='tramstop'){const tag=tramStopCostTag(view.city,view.sim,view.hover);tile(view.hover.x,view.hover.y,tag.bad?0xdf9696:0x6fb8ab,.55);showCostTag(tag);return;}
  if(view.transitMode==='track'){const [a,b]=drag?screenL(clampCell(drag.start),clampCell(drag.end),view.camera.facing):[view.hover,view.hover],p=trackPlan(view.city,view.sim.tracks,a,b),S=view.city.size;
   for(const q of p.path){const i=q.y*S+q.x;tile(q.x,q.y,!isTrackRoad(view.city.roads[i])?0xc9c3b8:p.off?0xe5a6a2:0x2f8f83,.5);}
   showCostTag(auster?{text:zh('财政紧缩中：暂停新建设施（请先扭亏转正或还款）'),bad:true}:trackCostTag(p,view.sim.money));return;}
  if(view.transitMode==='lane'){const [a,b]=drag?screenL(clampCell(drag.start),clampCell(drag.end),view.camera.facing):[view.hover,view.hover],p=lanePlan(view.city,view.sim.lanes,a,b),S=view.city.size;
   for(const q of p.path){const i=q.y*S+q.x;tile(q.x,q.y,view.city.roads[i]!==LANE_LEVEL?0xc9c3b8:p.off?0xe5a6a2:0xd9876a,.55);}
   showCostTag(auster?{text:zh('财政紧缩中：暂停新建设施（请先扭亏转正或还款）'),bad:true}:laneCostTag(p,view.sim.money));return;}
  const o=view.city.at(view.hover.x,view.hover.y),st=o?.kind==='stop'||o?.kind==='tramstop'||o?.kind==='pier'||o?.kind==='metrostation';if(st)tile(o!.x,o!.y,0xfff8ea,.75);
  showCostTag(st?{text:view.draft?.stops.includes(o!.id)?zh('再点一次：从线路中去掉'):o!.kind==='metrostation'?zh('点击：加入地铁线路'):o!.kind==='pier'?zh('点击：加入渡轮线路'):o!.kind==='tramstop'?zh('点击：加入电车线路'):zh('点击：加入线路'),bad:false}:null);
 }
 document.querySelectorAll<HTMLButtonElement>('[data-transit]').forEach(b=>b.onclick=()=>{view.sound.click();selectTransitMode(b.dataset.transit as TransitMode);if(view.tool!=='transit')selectTool('transit');});
 $('#line-save').onclick=()=>{if(!view.draft)return;const r=act({t:'line',line:draftLine(view.draft,view.sim.lines,view.sim.nextLine)});if(r.ok){if(r.msg)actions.status(r.msg);setDraft(null);actions.changed();}};
 $('#line-cancel').onclick=()=>setDraft(null);
 $('#line-list').onclick=e=>{const t=(e.target as Element).closest<HTMLElement>('[data-line-edit],[data-line-del],[data-line-veh],[data-line-inspect]');if(!t)return;view.sound.click();
  if(t.dataset.lineInspect){if(view.layer!=='transit')setLayer('transit');inspected=Number(t.dataset.lineInspect);paintHover();return;}
  if(t.dataset.lineVeh){const r=act({t:'vehicles',id:Number(t.dataset.lineVeh),n:Number(t.dataset.n)});if(r.ok&&r.msg)actions.status(r.msg);if(r.ok)actions.changed();return;}
  if(t.dataset.lineDel){const r=act({t:'unline',id:Number(t.dataset.lineDel)});if(r.ok&&r.msg)actions.status(r.msg);if(view.draft?.id===Number(t.dataset.lineDel))setDraft(null);actions.changed();return;}
  const l=view.sim.lines.find(x=>x.id===Number(t.dataset.lineEdit));if(!l)return;view.transitMode='line';selectTransitMode('line');setDraft({id:l.id,stops:[...l.stops],...(l.mode?{mode:l.mode}:{})});};
 document.querySelectorAll<HTMLButtonElement>('[data-industry]').forEach(b=>b.onclick=()=>{view.sound.click();selectIndustry(Number(b.dataset.industry) as Zone);if(view.tool!=='zoneI')selectTool('zoneI');});
 document.querySelectorAll<HTMLButtonElement>('[data-green]').forEach(b=>b.onclick=()=>{view.sound.click();selectGreen(Number(b.dataset.green));if(view.tool!=='tree')selectTool('tree');});
 document.querySelectorAll<HTMLButtonElement>('[data-density]').forEach(b=>b.onclick=()=>{view.sound.click();selectDensity(Number(b.dataset.density) as Zone);if(view.tool!=='zoneR')selectTool('zoneR');});
 document.querySelectorAll<HTMLButtonElement>('[data-size]').forEach(b=>b.onclick=()=>{view.sound.click();selectSize(b.dataset.size as 'small'|'large');});
 document.querySelectorAll<HTMLButtonElement>('[data-facility-group]').forEach(b=>b.onclick=()=>{
  const group=b.dataset.facilityGroup;if(group===facilityGroup(view.serviceKind))return;view.sound.click();
  selectService(group==='garbage'?'garbage':group==='culture'?CULTURE_KINDS[0]:group==='energy'?CLEAN_KINDS[0]:serviceSize==='large'?largeOf('utility'):'utility');
 });
 document.querySelectorAll<HTMLButtonElement>('[data-service]').forEach(b=>b.onclick=()=>{view.sound.click();selectService(b.dataset.service as Facility);if(view.tool!=='service')selectTool('service');fold(false);});
 document.querySelectorAll<HTMLInputElement>('[data-tax]').forEach(i=>i.oninput=()=>{actions.edit({t:'taxes',taxes:setMaster(view.sim.taxes,i.dataset.tax as 'r'|'c'|'i',Number(i.value))});actions.updateHud();});
 document.querySelectorAll<HTMLInputElement>('[data-tax-res]').forEach(i=>i.oninput=()=>{actions.edit({t:'taxes',taxes:setResRate(view.sim.taxes,i.dataset.taxRes as WealthTier,Number(i.value))});actions.updateHud();});
 document.querySelectorAll<HTMLInputElement>('[data-tax-ind]').forEach(i=>i.oninput=()=>{actions.edit({t:'taxes',taxes:setIndRate(view.sim.taxes,i.dataset.taxInd as IndTaxKey,Number(i.value))});actions.updateHud();});
 document.querySelectorAll<HTMLInputElement>('[data-budget]').forEach(i=>i.oninput=()=>{actions.edit({t:'budget',kind:i.dataset.budget as ServiceKind,budget:Number(i.value)/100});actions.updateHud();});
 document.querySelectorAll<HTMLSelectElement>('[data-funding]').forEach(i=>i.onchange=()=>{view.sound.click();act({t:'funding',key:i.dataset.funding as FundingKey,tier:i.value as Funding[FundingKey]});actions.updateHud();});
 $('#open-services').onclick=()=>{view.sound.click();actions.closeDrawers();openServices(view.sim);};
 $('#open-ledger').onclick=()=>{view.sound.click();actions.closeDrawers();openLedger(view.city,view.sim,view.analysis);};
 $('#open-treasury').onclick=()=>{view.sound.click();actions.closeDrawers();openLedger(view.city,view.sim,view.analysis);focusTreasury();};
 let drag:{start:Point;end:Point}|null=null,picked:Building|undefined;
 function showCostTag(tag:{text:string;bad:boolean}|null){const el=$('#cost-tag');if(!tag){el.hidden=true;return;}el.hidden=false;el.textContent=tag.text+(view.payInParts&&canInstall(view.sim,placementCost())?zh` · 分12个月 · 约${yuan(installmentPart({remaining:installmentTotal(placementCost()),monthsLeft:12}))}/月`:``);el.classList.toggle('bad',tag.bad);el.style.left=`${view.pointer.x+18}px`;el.style.top=`${view.pointer.y+18}px`;}
 // Recomputed only when the hovered cell (or tool / map / budget) changes. The preview is the coverage the simulation will have
 // once the facility stands: same load-scaled function, with the planned site's reach and capacity (servicePreview). The current
 // coverage and road distances it compares against are cached per map version, so a hover costs one coverage pass; only chunks
 // whose cells change (now or on the previous cell) repaint their info layer.
 let previewBase:{key:string;dist:Uint8Array;cur:Float32Array|null}|null=null;
 function updateServicePreview(){
  const kind=view.serviceKind==='library'?'library':view.serviceKind==='highschool'?'highschool':serviceOf(view.serviceKind);
  if(view.tool!=='service'||!view.hover||!kind||kind==='utility'){clearServicePreview();return;}
  const bgt=serviceBudget(view.sim,kind==='highschool'||kind==='library'?'school':kind);
  const at=serviceAt(view.hover),key=`${view.serviceKind}:${at.x},${at.y}:${view.cityVersion}:${bgt}`;if(key===view.previewKey)return;view.previewKey=key;
  const bk=`${view.serviceKind}:${view.cityVersion}:${bgt}`;
  if(previewBase?.key!==bk){const dist=previewBase&&previewBase.key.endsWith(`:${view.cityVersion}:${bgt}`)?previewBase.dist:roadDistance(view.city);previewBase={key:bk,dist,cur:kind==='library'?libraryLayer(view.city,bgt):isIncidentKind(kind)?view.analysis?.coverage[kind]??null:effectiveCoverage(view.city,kind,bgt,dist).cov};}
  const m=servicePreview(view.city,view.serviceKind,bgt,previewBase.dist,at,previewBase.cur,view.analysis?.traffic.cost);
  const gain=new Float32Array(m.cov.length);for(const i of m.gain)gain[i]=1;
  view.coveragePreview={kind:m.kind,cov:m.cov,gain};
  const touched=new Set<number>();for(const i of m.changed)touched.add(view.groundChunks.chunkKey(i));
  repaintInfoChunks(new Set([...view.previewChunks,...touched]));view.previewChunks=touched;
 }
 function clearServicePreview(){if(!view.coveragePreview&&!view.previewChunks.size)return;view.coveragePreview=null;view.previewKey='';repaintInfoChunks(view.previewChunks);view.previewChunks=new Set();}
 function repaintInfoChunks(ids:Set<number>){view.groundChunks.repaintInfoChunks(ids);}
 function paintHover(){
  const iso=project(view.camera.facing);view.overlay.clear();view.overlay.alpha=1;updateInspection();let tag:{text:string;bad:boolean}|null=null;
  if(eyedropper){showCostTag(null);clearServicePreview();return;}
  if(view.expandView){paintExpand();return;}
  const tile=(x:number,y:number,c:number,a=.5)=>{const ez=flatPick()?0:view.city.elev(x,y),pts=[iso(x,y,ez),iso(x+1,y,ez),iso(x+1,y+1,ez),iso(x,y+1,ez)];view.overlay.poly(pts.flatMap(t=>[t.x,t.y])).fill({color:c,alpha:a}).stroke({color:INK,width:1,alpha:.35});};
  if(view.tool==='select' && view.selectedId!==null && !view.underground.on){
   for(const id of view.analysis?.shopping.customers.get(view.selectedId)??[]){
    const b=view.city.buildings.get(id);if(!b)continue;
    for(let y=b.y;y<b.y+b.d;y++)for(let x=b.x;x<b.x+b.w;x++)tile(x,y,0x82b5a1,.55);
   }
  }
  if(!view.hover){showCostTag(null);if(view.tool==='service')clearServicePreview();return;}
  const auster=!view.sim.free&&view.sim.austerity.active;
  if(view.tool==='road'){const [a,b]=drag?screenL(drag.start,drag.end,view.camera.facing):[view.hover,view.hover],plan=roadPlan(a,b),ruled=!!roadPlanRule(view.city,view.sim,plan,view.roadLevel);tag=roadCostTag(view.city,view.sim.money,a,b,view.roadLevel,auster,view.sim);for(const p of plan.path)tile(p.x,p.y,ruled||plan.blocked||plan.steep||plan.cost>view.sim.money?0xdf9696:0x9e98d6,.55);showCostTag(tag);return;}
  const z=actions.zoneFor(view.tool);
  if(z||view.tool==='erase'){
   if(view.tool==='erase'&&!drag&&picked){const b=picked;tag=eraseCostTag(view.city,view.hover,view.hover,b);for(let y=b.y;y<b.y+b.d;y++)for(let x=b.x;x<b.x+b.w;x++)tile(x,y,0xe5a6a2,.6);showCostTag(tag);return;}
   const [a,b]=drag?screenL(clampCell(drag.start),clampCell(drag.end),view.camera.facing):[view.hover,view.hover],r=rect(a,b);
   tag=z?zoneCostTag(view.city,a,b,z,auster):eraseCostTag(view.city,a,b);
   for(let y=r.y0;y<=r.y1;y++)for(let x=r.x0;x<=r.x1;x++)tile(x,y,z?ZONE_COLOR[z]:0xe5a6a2,.45);showCostTag(tag);return;
  }
  // The coverage layer under a facility is itself green/red, so the footprint gets a light fill and a haloed outline to stand out.
  if(view.tool==='service'){const at=serviceAt(view.hover),spot=serviceSpot(at),ok=spot.ok,{x,y}=at,{w,d}=spot,ez=view.city.elev(x,y);tag=serviceCostTag(view.city,placementSim(),view.serviceKind,at);
   const pts=[iso(x,y,ez),iso(x+w,y,ez),iso(x+w,y+d,ez),iso(x,y+d,ez)].flatMap(t=>[t.x,t.y]);
   view.overlay.poly(pts).fill({color:ok?0xfff8ea:0xd9534f,alpha:ok?.6:.55}).stroke({color:0xffffff,width:6,alpha:.95,join:'round'});
   view.overlay.poly(pts).stroke({color:ok?0x2f7a62:0xb53a36,width:2.5,alpha:1,join:'round'});
   updateServicePreview();showCostTag(tag);return;}
  if(view.tool==='transit'){paintTransitHover(tile);return;}
  if(view.tool==='tree'){const ok=view.city.canPlace(view.hover.x,view.hover.y,1,1);tag=treeCostTag(view.city,view.sim.money,view.hover,view.green<0?undefined:view.green,auster);tile(view.hover.x,view.hover.y,ok?0x82b5a1:0xdf9696,.55);showCostTag(tag);return;}
  showCostTag(null);
 }
 // --- Map expansion (#58) ---------------------------------------------------------
 // A view over the 浏览 tool: blocks for sale are outlined in green; hovering one shows its price and what it holds, a click buys it.
 const blockAt=(p:Point|null)=>p&&view.city.inside(p.x,p.y)?view.city.blockOf(p.x,p.y):-1;
 function expandTag(k:number){const left=expandLeft(view.city,view.sim.milestone),price=expandPrice(view.city),info=blockInfo(view.city,k);
  const what=zh`水面 ${Math.round(info.water*100)}%${info.roads?zh` · 已有道路 ${info.roads} 格`:''}`;
  if(left<=0)return {text:zh`${what} · 没有扩张名额（下个里程碑发放）`,bad:true};
  return {text:zh`买下 ${yuan(price)} · ${what} · 名额 ${left}`,bad:price>view.sim.money};}
 function paintExpand(){
  const B=view.city.blocks,h=blockAt(view.hover),iso=project(view.camera.facing);
  for(let k=0;k<B*B;k++){if(!canExpand(view.city,k))continue;const x0=(k%B)*BLOCK,y0=Math.floor(k/B)*BLOCK,x1=Math.min(view.city.size,x0+BLOCK),y1=Math.min(view.city.size,y0+BLOCK);
   const pts=[iso(x0,y0),iso(x1,y0),iso(x1,y1),iso(x0,y1)].flatMap(t=>[t.x,t.y]);
   view.overlay.poly(pts).fill({color:0x82b5a1,alpha:k===h?.35:.12}).stroke({color:0x2f7a62,width:k===h?4:2,alpha:.9,join:'round'});}
  showCostTag(h>=0&&canExpand(view.city,h)?expandTag(h):h>=0&&!view.city.open[h]?{text:zh('只能买和已开放区域相邻的地块'),bad:true}:null);
 }
 function expandText(){const left=expandLeft(view.city,view.sim.milestone),all=view.city.blocks**2,n=openCount(view.city);
  return n>=all?zh('整张地图都已开放。'):zh`已开放 ${n} / ${all} 块 · 扩张名额 ${left} · 下一块 ${yuan(expandPrice(view.city))}`;}
 function setExpandView(on:boolean){if(on&&view.tool!=='select')selectTool('select');if(on&&eyedropper)setEyedropper(false);view.expandView=on;$('#expand-bar').hidden=!on;refreshExpand();actions.closeDrawers();paintHover();actions.updateGuide();
  if(on)actions.status(openCount(view.city)>=view.city.blocks**2?zh('整张地图都已开放。'):zh('扩张：点击绿色框里的地块买下它。Esc 或「完成」退出。'));}
 function refreshExpand(){const rule=expandRule(view.sim),t=rule||expandText(),all=openCount(view.city)>=view.city.blocks**2,n=$('#expand-note');
  n.textContent=rule?zh('⊘ 不能扩张'):all?'':t;n.hidden=!rule&&all;if(rule)n.title=rule;else n.removeAttribute('title');$('#expand-open').title=rule||(all?zh('整张地图都已开放'):zh('查看和购买相邻的地块'));if(view.expandView)$('#expand-text').textContent=zh`扩张 · ${t}`;}
 async function expandClick(c:Point){const k=blockAt(c);if(k<0)return;
  if(!canExpand(view.city,k)){actions.status(view.city.open[k]?zh('这块地已经开放了。'):zh('只能买和已开放区域相邻的地块。'));return;}
  const tag=expandTag(k);if(tag.bad&&expandLeft(view.city,view.sim.milestone)<=0){actions.status(zh('扩张名额用完了：下一个人口里程碑会发新的名额。'));return;}
  if(await actions.askChoice(zh('买下这块地？'),zh`${BLOCK}×${BLOCK} 格 · ${tag.text}。买下后可以在上面建造，不能退回。`,[['cancel',zh('取消'),true],['ok',zh('买下')]])!=='ok')return;
  act({t:'expand',block:k});actions.changed();refreshExpand();paintHover();}
 $('#expand-open').onclick=()=>setExpandView(true);
 $('#expand-done').onclick=()=>setExpandView(false);
 // The tool panel eases to its new height and the tool name fades in (#278).
 function selectTool(t:Tool){
  const ctx=$('.tool-context'),head=$('#tool-context-head'),renamed=TOOL_INFO[t].label!==$('#tool-name').textContent;
  morphHeight(ctx,()=>pickToolNow(t));if(renamed)fadeIn(head);
 }
 function pickToolNow(t:Tool){
  setEyedropper(false);
  if(t!=='select'&&view.expandView){view.expandView=false;$('#expand-bar').hidden=true;}
  if(t!==view.tool)view.payInParts=false;
  if(view.tool==='service'&&t!=='service'){clearServicePreview();setLayer(view.layerBeforeService);}
  if(t==='service'&&view.tool!=='service')view.layerBeforeService=view.layer;
  if(view.tool==='transit'&&t!=='transit'){view.underground.tool(false);view.vehicles.underground=view.underground.on;$('#underground').setAttribute('aria-pressed',String(view.underground.on));view.draft=null;view.draftP=null;setLayer(view.layerBeforeTransit);}
  if(t==='transit'&&view.tool!=='transit'){view.layerBeforeTransit=view.layer;setLayer('transit');}
  view.tool=t;document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>{const active=b.dataset.tool===t;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
  $('#tool-name').textContent=TOOL_INFO[t].label;setHint(TOOL_INFO[t].hint);$('#densities').hidden=t!=='zoneR';$('#industries').hidden=t!=='zoneI';$('#roadlevels').hidden=t!=='road';$('#greens').hidden=t!=='tree';$('#transit').hidden=t!=='transit';
  setPicking(t==='service'&&picking);
  if(t==='service')selectService(view.serviceKind);if(t==='zoneR')selectDensity(view.resZone);else if(t==='zoneI')selectIndustry(view.indZone);else if(t!=='select')actions.hideBuildingCard();if(t==='road')selectRoadLevel(view.roadLevel);if(t==='tree')selectGreen(view.green);if(t==='transit')selectTransitMode(view.transitMode);
  updateInstallmentOption();
  view.app.canvas.style.cursor=t==='select'?'grab':'crosshair';drag=null;paintHover();
 }
 // Toolbar buttons and the 1-9 keys toggle: picking the tool that is already active closes its panel and goes back to browse.
 // The facility grid covers much of the map (#347), so it is open only while the player is choosing: switching to 公共 from
 // the toolbar or keys, or 换设施. Picking a facility, or arriving at one any other way, folds it to the head line.
 let picking=false;
 function setPicking(on:boolean){picking=on;const t=$<HTMLButtonElement>('#services-toggle'),svc=view.tool==='service';
  $('#services').hidden=!svc||!on;t.hidden=!svc;t.setAttribute('aria-expanded',String(on));t.textContent=on?zh('收起 ▴'):zh('换设施 ▾');}
 const fold=(on:boolean)=>morphHeight($('.tool-context'),()=>setPicking(on));
 $('#services-toggle').onclick=()=>{view.sound.click();fold(!picking);};
 function toggleTool(t:Tool){const next=t!=='select'&&view.tool===t?'select':t;if(next==='service')picking=true;selectTool(next);}
 document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(b=>b.onclick=()=>{view.sound.tool();toggleTool(b.dataset.tool as Tool);});
 return {
  onAck,
  updateInstallmentOption,
  renderLines,
  inspectAt,
  selectTool,
  toggleTool,
  get eyedropper(){return eyedropper;},
  setEyedropper,
  pickTool,
  selectService,
  serviceAt,
  clearServicePreview,
  setLayer,
  setExpandView,
  refreshExpand,
  largeFacilitiesAvailable,
  get serviceSize(){return serviceSize;},set serviceSize(value){serviceSize=value;},
  paintFacilityGroups,
  selectTransitMode,
  paintHover,
  screenWorld,
  cell,
  clampCell,
  hitBuilding,
  placementCost,
  undoLast,redoLast,
  playSound,
  act,
  setUnderground,
  transitClick,
  get drag(){return drag;},set drag(value){drag=value;},
  showCostTag,
  get picked(){return picked;},set picked(value){picked=value;},
  expandClick
 };
}
