import { zh, lang, saveLang, type Lang } from './i18n';
import { Container } from 'pixi.js';
import { createNew } from './terrain';
import { PRESET_LABEL, type Preset, City, createDemo, MAP_SIZE } from './core';
import { ArtCache } from './art';
import { openDemo, dateLabel, type SimState, type AnalysisView } from './sim';
import { applyEdit, type Edit, type EditResult, type Facility } from './edits';
import type { UndoEntry } from './confirm';
import { streetsOf, streetAt } from './names';
import { openIndustry, industryDialog } from './industryui';
import { openServices, serviceDialog } from './serviceui';
import { openPeople, peopleDialog } from './peopleui';
import { openAlbum } from './albumui';
import { Celebration } from './celebrate';
import { Growth } from './growth';
import { type AlbumPhoto } from './album';
import { SimLink } from './simlink';
import { GroundChunks, type CoveragePreview } from './ground';
import { Hud } from './hud';
import type { Notice } from './notices';
import { store as saveStore, saveErrorText, type CityMeta, type CitySave } from './save';
import { readSave, loadCity, toStored, encodeSaveFile, decodeSaveFile, saveFileName, SaveContentError, type SaveGame } from './savefile';
import { PERSIST_NOTE, type PersistState } from './persist';
import { SaveManager, saveBeforeSwitch, cityLine, type Dump } from './saving';
import { type Spot } from './blockers';
import { Vehicles } from './vehicles';
import type { CityMotion } from './citymotion';
import { seasonOf, type Season } from './seasons';
import { Ambience } from './ambience';
import { Sound } from './audio';
import { normalizeCityName, DEFAULT_CITY_NAME, DEMO_CITY_NAME, cityShown, CHALLENGE_CITY_NAMES } from './goals';
import { softById } from './events';
import { SPEED_GLYPH, SPEED_LABEL, PAUSE_ICON, type Tool, type Layer } from './tools';
import { createChallenge, startChallenge, challengeById } from './challenges';
import { wireWelcome, wireChallengeShare, paintChallengeShare, resetChallengeCode, pickedMode, pickedChallenge } from './challengeui';
import { createScenario, SCENARIOS } from './scenarios';
import { paintScenario, pickedScenario, scenarioTabActive, wireScenarioUI } from './scenarioui';
import type { Shown } from './scene';

type CityUIView={
 readonly sound:Sound;
 readonly eventDlg:HTMLDialogElement;
 eventDeferred:string | null;
 readonly streetLayer:Container;
 readonly vehicles:Vehicles;
 readonly ambience:Ambience;
 occlusionTraffic:AnalysisView['traffic']|null;
 readonly celeb:Celebration;
 glow:number;
 readonly growth:Growth;
 readonly cityMotion:CityMotion;
 readonly landed:Set<number>;
 readonly born:Map<number, number>;
 readonly cache:ArtCache;
 sim:SimState;
 expandView:boolean;
 city:City;
 speed:number;
 lastSpeed:number;
 stress:boolean;
 readonly layer:Layer;
 analysis:AnalysisView | null;
 coveragePreview:CoveragePreview;
 previewKey:string;
 previewChunks:Set<number>;
 selectedId:number | null;
 readonly selectedStreet:{ at: number; axis: "x" | "y"; } | null;
 readonly sprites:Map<number, Shown>;
 season:Season;
 readonly link:SimLink;
 cityId:string | null;
 readonly saves:SaveManager;
 readonly persistState:PersistState | null;
 readonly hud:ReturnType<typeof Hud>;
 cityVersion:number;
 selectedLot:{ x: number; y: number; } | null;
 albumDue:{ id: string; level: number; name: string; }[];
 readonly groundChunks:ReturnType<typeof GroundChunks>;
 streetPaint:{ key: string; texts: Container[]; };
};
type CityUIActions={
 freshSim:(c: City) => SimState;
 edit:(e: Edit, undoing?: UndoEntry | undefined) => EditResult;
 loadWorker:() => void;
 dumpWorker:() => Promise<Dump>;
 status:(s: string, kind?: Notice) => void;
 fail:(s: string) => void;
 locate:(spot: Spot, what: string) => void;
 glance:(spot: Spot, what: string) => void;
 selectTool:(t: Tool) => void;
 selectService:(k: Facility) => void;
 clearServicePreview:() => void;
 setLayer:(next: Layer, announce?: boolean) => void;
 updateGuide:() => void;
 updateAlerts:() => void;
 changed:() => void;
 refreshUnlocks:() => void;
 hideBuildingCard:() => void;
 playSound:(r: EditResult) => void;
 home:() => void;
 /** The player is mid-drag, taking photos, or reading another dialog or drawer: a city event waits behind its alert. */
 busy:() => boolean;
};
export function CityUI(view:CityUIView,actions:CityUIActions){
 const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
 // No separate pause button: clicking the running speed pauses, and that button shows a pause icon until it is clicked again to resume.
 function setSpeed(s:number){view.speed=s;if(s)view.lastSpeed=s;view.link.speed(s);actions.updateGuide();document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>{const n=Number(b.dataset.speed),on=n===s,paused=!s&&n===view.lastSpeed;b.classList.toggle('active',on);b.classList.toggle('paused',paused);b.setAttribute('aria-pressed',String(on));if(paused)b.innerHTML=PAUSE_ICON;else b.textContent=SPEED_GLYPH[n];b.setAttribute('aria-label',paused?zh`已暂停 · 点击或按空格以${SPEED_LABEL[n]}继续`:on?zh`${SPEED_LABEL[n]} · 再点或按空格暂停`:SPEED_LABEL[n]);b.title=b.getAttribute('aria-label')!;});}
 document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach(b=>b.onclick=()=>{const n=Number(b.dataset.speed);setSpeed(n===view.speed?0:n);});
 function replaceCity(next:City,nextSim:SimState){view.celeb.cancel();view.growth.clear();view.cityMotion.finish();view.landed.clear();view.albumDue=[];view.glow=0;$('#banner-skip').hidden=true;if(view.expandView){view.expandView=false;$('#expand-bar').hidden=true;}view.city=next;view.sim=nextSim;view.analysis=null;view.selectedLot=null;view.coveragePreview=null;view.previewKey='';view.previewChunks=new Set();view.born.clear();view.selectedId=null;actions.hideBuildingCard();view.hud.reset();view.vehicles.clear();view.ambience.reset();for(const s of view.sprites.values()){s.sprite.destroy();s.flag?.destroy();s.lit?.destroy();}view.sprites.clear();view.cache.clear();for(const t of view.streetPaint.texts)t.destroy();view.streetLayer.removeChildren();view.streetPaint={key:'',texts:[]};view.season=seasonOf(view.sim.day);
  view.occlusionTraffic=null;actions.loadWorker();setSpeed(view.speed);view.groundChunks.resetChunks();view.cityVersion++;actions.refreshUnlocks();actions.home();view.eventDeferred=null;eventAnnounced=null;if(view.eventDlg.open)view.eventDlg.close();if(industryDialog().open)industryDialog().close();if(serviceDialog().open)serviceDialog().close();if(peopleDialog().open)peopleDialog().close();syncSoftEvent(true);}
 // The stress-test city is not kept (no id); leaving it opens 我的城市.
 $('#stress').onclick=async()=>{if(view.stress){view.stress=false;$('#stress').textContent=zh('载入密集测试城');return openCities();}
  if(!(await switchCity(()=>{const c=createDemo(true);playCity(c,actions.freshSim(c),null);})))return;
  view.stress=true;$('#stress').textContent=zh('离开密集测试城');actions.status(zh('已载入密集测试城：256×256，模拟照常在后台线程运行。不会保存。'));};
 const newId=()=>globalThis.crypto?.randomUUID?.()??`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,10)}`;
 const DEMO_NAME=DEMO_CITY_NAME;
 // Play a city under an id (a new one unless it came from the list) and save it at once, so it shows in 我的城市.
 function playCity(c:City,s:SimState,id:string|null=newId()){replaceCity(c,s);paintScenario(s);view.cityId=id;if(id)view.saves.autoSave();}
 // A saved city; returns a note for the status line when an old save got its free road out of town (#53).
 function playSave(g:SaveGame,id?:string){const {city:c,linked,districtNames,rawFreight}=loadCity(g,MAP_SIZE);view.hud.setDemo(g.sim.cityName===DEMO_NAME);playCity(c,{...g.sim,districtNames,rawFreight},id);return linked?zh`为了让城外居民能搬进来，已免费修通 ${linked} 格道路到地图边缘。`:'';}
 function resumeCity(g:CitySave,id:string){const note=playSave(g,id),name=cityShown(g.sim.cityName),date=dateLabel(g.sim.day);
  actions.status(g.fromBackup?zh`无法读取主存档，已从月末备份恢复「${name}」：${date}。${note}`:zh`欢迎回到「${name}」：${date}。${note}`);}
 // The terrain preset picked in the new-city dialog; a fresh random seed every time (the seed is saved with the city).
 const pickedPreset=()=>(document.querySelector<HTMLInputElement>('input[name="new-preset"]:checked')?.value??'plain') as Preset;
 // The play mode picked in the new-city dialog (#84): 经营 (the usual city), 自由建造 or 挑战 (challengeui.ts).
 // A free-build city starts as a usual one and takes the same one-way edit a converted city takes (edits.ts), so both are one rule.
 // A challenge is its fixed map (challenges.ts), a fresh sim turned into its start, and no guide.
 function newCity(guided:boolean,name:string){const mode=pickedMode();view.hud.setDemo(false);
  if(mode==='challenge'){const id=pickedChallenge(),ch=challengeById(id)!,c=createChallenge(id,MAP_SIZE),s=actions.freshSim(c);startChallenge(s,id);s.tutorial=-1;s.cityName=normalizeCityName(name||CHALLENGE_CITY_NAMES[id]||ch.name);playCity(c,s);actions.selectTool('road');
   actions.status(zh`「${cityShown(s.cityName)}」：挑战「${ch.name}」。${ch.goal}月份从今天算起，设置里看进度。`);return;}
  const c=createNew(MAP_SIZE,{preset:pickedPreset(),seed:(Math.random()*2**31)>>>0}),s=actions.freshSim(c),free=mode==='free';s.tutorial=guided?0:-1;s.cityName=normalizeCityName(name);if(free)applyEdit(c,s,{t:'freeBuild'});playCity(c,s);actions.selectTool(guided?'service':'road');if(guided)actions.selectService('utility');actions.status(zh`「${cityShown(s.cityName)}」：一片新的${PRESET_LABEL[c.land!.preset]}${free?zh('，自由建造：资金不限，整张地图都开放'):''}。先在大道边建一座水电站，再拖出第一条街吧。`);}
 function demoCity(name:string){const c=openDemo(),s=actions.freshSim(c);s.cityName=normalizeCityName(name||DEMO_NAME);view.hud.setDemo(true);playCity(c,s);actions.status(zh`欢迎来到「${cityShown(s.cityName)}」。铺路、划区，看城市慢慢长大。`);}
 const confirmDlg=$<HTMLDialogElement>('#confirm-dialog');
 let confirmResolve:((choice:string)=>void)|null=null;
 // A modal with the given choices ([value, label, primary?]); Esc answers 'cancel'. The first choice gets focus.
 function askChoice(title:string,body:string,choices:[string,string,boolean?][]){return new Promise<string>(resolve=>{confirmResolve=resolve;$('#confirm-title').textContent=title;$('#confirm-body').textContent=body;
  const box=$('#confirm-choices');box.replaceChildren(...choices.map(([v,label,primary])=>{const b=document.createElement('button');b.className=primary?'btn primary':'btn';b.textContent=label;b.dataset.choice=v;b.onclick=()=>{confirmDlg.close();confirmResolve?.(v);confirmResolve=null;};return b;}));
  confirmDlg.showModal();});}
 confirmDlg.addEventListener('cancel',()=>{confirmResolve?.('cancel');confirmResolve=null;});
 // Leaving a city saves it first (saveBeforeSwitch in saving.ts); nothing is lost, so there is no "are you sure".
 async function switchCity(go:()=>void){closeDrawers();if(!(await saveBeforeSwitch(view.saves,askChoice)))return false;go();return true;}
 view.hud.bindGuide();
 // Every load (city list, file) is migrated and checked first (savefile.ts); a damaged or too-new save is refused with its
 // reason and the current city stays.
 $('#export').onclick=async()=>{try{const d=await actions.dumpWorker(),g=readSave(toStored(d.game)),name=saveFileName(g);
  const album=$<HTMLInputElement>('#export-album').checked&&view.cityId?await saveStore.getAlbum(view.cityId):undefined;
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([encodeSaveFile(g,album)],{type:'application/json'}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  actions.status(zh`已导出：${name}（${dateLabel(g.sim.day)}）${album?.length?zh`，带上了 ${album.length} 张相册照片`:''}。`);}catch(e){actions.fail(zh`导出失败：${saveErrorText(e)}。`);}};
 const importInput=$<HTMLInputElement>('#import-file');
 $('#import').onclick=()=>{importInput.value='';importInput.click();};
 importInput.onchange=async()=>{const file=importInput.files?.[0];if(!file)return;let g:SaveGame&{album?:AlbumPhoto[]};
  try{if(file.size>64e6)throw new SaveContentError('corrupt',zh('文件过大'));g=decodeSaveFile(await file.text());}catch(e){return actions.fail(zh`导入失败：${saveErrorText(e)}。当前城市没有变化。`);}
  // An imported file becomes a new city in 我的城市; the current one is saved and stays in the list.
  const got=g;let note='';if(await switchCity(()=>{note=playSave(got);})){
   if(got.album?.length&&view.cityId)try{await saveStore.putAlbum(view.cityId,got.album);note+=zh`相册 ${got.album.length} 张也一起导入了。`;}catch(e){note+=zh`相册没导入：${saveErrorText(e)}。`;}
   actions.status(zh`已导入「${cityShown(got.sim.cityName)}」：${dateLabel(got.sim.day)}，已加入「我的城市」。${note}`);}};
 // Top-bar drawers: finance / settings. One open at a time.
 const DRAWER_BTNS:Record<string,string>={finance:'hud-money',settings:'btn-settings'};
 function closeDrawers(){for(const id of Object.keys(DRAWER_BTNS)){const d=$(`#drawer-${id}`);d.hidden=true;const b=$(`#${DRAWER_BTNS[id]}`);b.setAttribute('aria-pressed','false');}}
 function openDrawer(id:string){const d=$(`#drawer-${id}`),was= !d.hidden;closeDrawers();if(was)return;d.hidden=false;$(`#${DRAWER_BTNS[id]}`).setAttribute('aria-pressed','true');}
 document.querySelectorAll<HTMLButtonElement>('.info-btn').forEach(b=>{const [kind,arg]=(b.dataset.info??'').split(':');if(!kind)return b.classList.add('static');b.onclick=kind==='panel'?()=>{view.sound.click();if(arg==='service')openServices(view.sim);else if(arg==='people')openPeople(view.city,view.sim,view.analysis,{id:view.selectedId,street:view.selectedStreet});else openIndustry(view.sim.monthStats);}:()=>{view.sound.click();actions.clearServicePreview();actions.setLayer(view.layer===arg?'none':arg as Layer,true);};});
 $('.city-pop').onclick=()=>{view.sound.click();openPeople(view.city,view.sim,view.analysis,{id:view.selectedId,street:view.selectedStreet});};
 $('#hud-money').onclick=()=>{view.sound.click();openDrawer('finance');};
 $('#btn-settings').onclick=()=>{view.sound.click();if($('#drawer-settings').hidden)paintChallengeShare(view.city,view.sim);openDrawer('settings');};
 document.querySelectorAll('[data-close-drawer]').forEach(b=>(b as HTMLButtonElement).onclick=()=>closeDrawers());
 document.addEventListener('pointerdown',e=>{const t=e.target as Node;if(!(t instanceof Element))return;if(t.closest('.drawer')||t.closest('[aria-controls^="drawer-"]')||t.closest('dialog'))return;closeDrawers();});
 // Debug panel: ?debug on load, F3 toggles.
 let debugMode=new URLSearchParams(location.search).has('debug');
 function setDebug(on:boolean,announce=false){debugMode=on;$('#debug-panel').hidden=!on;if(announce)actions.status(on?zh('已打开调试面板（F3 关闭）。'):zh('已关闭调试面板。'));}
 setDebug(debugMode);
 const dialog=$<HTMLDialogElement>('#help-dialog');$('#help').onclick=()=>dialog.showModal();$('#close-help').onclick=()=>dialog.close();
 // The welcome dialog doubles as 我的城市: on a first visit it asks for a name (and cannot be dismissed, there is no city yet);
 // from settings it lists every saved city to continue or delete, and starts new ones.
 const welcome=$<HTMLDialogElement>('#welcome'),newName=$<HTMLInputElement>('#new-name');
 const welcomed=()=>{localStorage.setItem('dreamcity.welcomed','1');view.sound.start();};
 function showCityError(message=''){const n=$('#city-error');n.textContent=message;n.hidden=!message;}
 let cityList:CityMeta[]=[];
 async function openCities(readError=''){
  try{cityList=(await saveStore.listCities())??[];}catch(e){cityList=[];readError||=zh`读取城市列表失败：${saveErrorText(e)}。`;}
  showCityError(readError);
  renderCities();newName.value='';resetChallengeCode();
  const first=!view.cityId;$('#welcome-close').hidden=first;$('#welcome-title').textContent=first?zh('欢迎来到梦城'):zh('我的城市');$('#welcome-intro').hidden=!first;
  if(!welcome.open)welcome.showModal();if(!cityList.length)newName.focus();
 }
 function renderPersist(){const n=$('#persist-note');n.textContent=PERSIST_NOTE;n.hidden=view.persistState!=='denied';}
 function renderCities(){
  renderPersist();
  $('#city-list-box').hidden=!cityList.length;
  $('#city-list').replaceChildren(...cityList.map(m=>{const li=document.createElement('li'),here=m.id===view.cityId;li.className=here?'slot current':'slot';li.dataset.city=m.id;
   const t=document.createElement('span'),n=document.createElement('b');n.textContent=cityShown(m.name);t.append(n,cityLine(m,dateLabel));
   // A stamped challenge (#84): a small red seal with the months it took.
   if(m.chDone&&m.challenge){const st=document.createElement('span');st.className='stamp';st.textContent=zh`${challengeById(m.challenge)?.name??zh('挑战')} · ${m.chMonths??0} 个月`;st.title=zh('挑战完成');t.append(st);}
   const go=document.createElement('button');go.className='btn-text';go.textContent=here?zh('当前'):zh('继续');go.disabled=here;go.dataset.open=m.id;go.setAttribute('aria-label',here?zh`当前城市「${cityShown(m.name)}」`:zh`继续「${cityShown(m.name)}」`);go.onclick=()=>openCity(m);
   const del=document.createElement('button');del.className='btn-text';del.textContent=zh('删除');del.disabled=here;del.setAttribute('aria-label',zh`删除「${cityShown(m.name)}」`);del.onclick=()=>removeCity(m);
   const alb=document.createElement('button');alb.className='btn-text';alb.textContent=zh('相册');alb.dataset.album=m.id;alb.setAttribute('aria-label',zh`「${cityShown(m.name)}」的成长相册`);alb.onclick=()=>void openAlbum(m,here);
   li.append(t,alb,go,del);return li;}));
 }
 async function openCity(m:CityMeta){let g:CitySave|undefined;showCityError();
  try{g=await saveStore.getCity(m.id);}catch(e){return showCityError(zh`读取「${cityShown(m.name)}」失败：${saveErrorText(e)}。当前城市没有变化。`);}
  if(!g)return showCityError(zh`找不到「${cityShown(m.name)}」的存档。`);
  const got=g;leavingWelcome=true;welcome.close();welcomed();
  if(!(await switchCity(()=>resumeCity(got,m.id))))openCities();}
 async function removeCity(m:CityMeta){
  if(await askChoice(zh`删除「${cityShown(m.name)}」？`,zh`${cityLine(m,dateLabel)}。删除后无法找回；想留底可以先继续它再「导出」。`,[['cancel',zh('取消'),true],['ok',zh('删除')]])!=='ok')return;
  try{await saveStore.deleteCity(m.id);actions.status(zh`已删除「${cityShown(m.name)}」。`);}catch(e){actions.fail(zh`删除失败：${saveErrorText(e)}。`);}
  await openCities();}
 let leavingWelcome=false;
 async function startNew(make:(name:string)=>void){const n=newName.value;leavingWelcome=true;welcome.close();welcomed();if(!(await switchCity(()=>make(n))))openCities();}
 $('#start-guided').onclick=()=>startNew(n=>newCity(true,n));
 $('#start-demo').onclick=()=>startNew(demoCity);
 $('#start-scenario').onclick=()=>{
  const id=pickedScenario();
  return startNew(name=>{
   const {city,sim}=createScenario(id);
   if(name.trim())sim.cityName=normalizeCityName(name);
   view.hud.setDemo(false);playCity(city,sim);actions.selectTool('select');actions.status(SCENARIOS[id].goals[0].text);
  });
 };
 wireWelcome();wireChallengeShare();wireScenarioUI();
 newName.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$(scenarioTabActive()?'#start-scenario':'#start-guided').click();}});
 $('#welcome-close').onclick=()=>welcome.close();
 // With no city yet the dialog stays: Esc is held back at keydown (Chrome lets a cancel event through without user activation),
 // and a close that gets through anyway reopens it.
 welcome.addEventListener('keydown',e=>{if(e.key==='Escape'&&!view.cityId)e.preventDefault();});
 welcome.addEventListener('cancel',e=>{if(!view.cityId)e.preventDefault();});
 welcome.addEventListener('close',()=>{if(!view.cityId&&!leavingWelcome)welcome.showModal();leavingWelcome=false;});
 $('#cities').onclick=()=>{closeDrawers();openCities();};
 // Free build (#84) from a usual city: one way, so it asks first. The worker applies the same edit and holds the rule.
 $('#go-free').onclick=async()=>{if(view.sim.free)return;closeDrawers();
  if(await askChoice(zh`把「${cityShown(view.sim.cityName)}」改成自由建造？`,zh('资金不再限制，设施和高层全部解锁，整张地图都开放。居民、通勤和吃饭照旧，里程碑照常庆祝，只是不再发奖励。改了之后，不能再改回经营。'),[['cancel',zh('再想想'),true],['ok',zh('改成自由建造')]])!=='ok')return;
  const r=actions.edit({t:'freeBuild'});if(!r.ok)return actions.fail(r.msg??zh('没能改成自由建造。'));
  actions.status(r.msg!);view.sound.milestone();actions.refreshUnlocks();actions.changed();};

 // Soft city events (#31; #43 review). The pending event lives in sim.pendingEvent (saved with the city) and blocks new ones until
 // answered. An event that arrives during play never opens a modal by itself (it would swallow clicks and shortcuts mid-drag): it
 // is announced once in the status line and waits as 「✉ 城市小事待处理」 in the alerts bar until clicked. Loading or importing a
 // city whose save has one pending opens it at once — the player just asked for that city. Esc (dialog cancel) means "later".
 let eventAnnounced:string|null=null;
 // Where an event happens (#82): the street its trace will go on, named in the dialog; after the choice the camera goes there.
 function eventPlace(at:number){if(at<0)return null;const n=view.city.size,x=at%n,y=(at/n)|0,st=streetAt(streetsOf(view.city,view.sim.streets),x,y,n);return {x,y,name:st?.name??null};}
 function showSoftEvent(id:string){
  const ev=softById(id);if(!ev||view.eventDlg.open)return;
  const place=eventPlace(view.sim.eventAt);
  $('#event-title').textContent=ev.title;$('#event-body').textContent=ev.body;$('#event-place').textContent=place?.name?zh`地点：${place.name}`:'';
  const box=$('#event-choices');box.innerHTML=ev.choices.map(c=>`<button type="button" class="btn" data-choice="${c.id}">${c.label}</button>`).join('');
  box.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach(b=>b.onclick=()=>{view.eventDeferred=null;view.eventDlg.close();const r=actions.edit({t:'event',choice:b.dataset.choice!});
   const t=r.ok?view.sim.traces[view.sim.traces.length-1]:undefined,p=t?eventPlace(t.at):null;
   if(p)actions.glance({x:p.x,y:p.y,w:1,d:1,tx:p.x,ty:p.y,tiles:1},p.name??ev.title);
   if(r.msg)actions.status(r.msg);actions.playSound(r);actions.updateAlerts();});
  view.eventDlg.showModal();actions.updateAlerts();
 }
 // open: called for a freshly loaded city (show its pending event); otherwise (snapshots, other dialogs closing) only announce.
 function syncSoftEvent(open=false){
  const id=view.sim.pendingEvent;
  if(!id||!softById(id)){if(view.eventDlg.open)view.eventDlg.close();view.eventDeferred=null;eventAnnounced=null;return;}
  if(view.eventDlg.open||dialog.open||welcome.open||confirmDlg.open)return;
  if(open&&id!==view.eventDeferred&&!actions.busy()){eventAnnounced=id;showSoftEvent(id);return;}
  if(id!==eventAnnounced){eventAnnounced=id;actions.status(zh`城市小事「${softById(id)!.title}」：点右上角提醒栏「✧ 城市小事待处理」来处理。`,'ambient');actions.updateAlerts();}
 }
 function reopenSoftEvent(){view.eventDeferred=null;if(view.sim.pendingEvent)showSoftEvent(view.sim.pendingEvent);}

 const nameInput=$('#city-name') as HTMLInputElement;
 const langSel=document.getElementById('lang') as HTMLSelectElement;langSel.value=lang;
 langSel.addEventListener('change',async()=>{const next=langSel.value as Lang;if(next===lang)return;if(!(await saveBeforeSwitch(view.saves,askChoice))){langSel.value=lang;return;}saveLang(next);location.reload();});
 nameInput.addEventListener('change',()=>{const n=normalizeCityName(nameInput.value);nameInput.value=n===DEFAULT_CITY_NAME?'':n;if(n!==view.sim.cityName){const r=actions.edit({t:'rename',name:n});if(r.msg)actions.status(r.msg);view.saves.autoSave();}});
 nameInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();nameInput.blur();}});
 return {
  renderPersist,
  closeDrawers,
  reopenSoftEvent,
  syncSoftEvent,
  askChoice,
  setDebug,
  get debugMode(){return debugMode;},
  setSpeed,
  replaceCity,
  openCities,
  newId,
  get DEMO_NAME(){return DEMO_NAME;},
  resumeCity,
  get confirmDlg(){return confirmDlg;},
  get dialog(){return dialog;},
  get welcome(){return welcome;}
 };
}
