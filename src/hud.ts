import { zh, LOCALE, LIST, ENUM, STOP, paren } from './i18n';
import type { Graphics } from 'pixi.js';
import { project, type Camera } from './camera';
import { SERVICE_KINDS, yuan, type City } from './core';
import { census, serviceBudget, dateLabel, type SimState, type AnalysisView } from './sim';
import { IND_TAX_KEYS, RES_TAX_KEYS, indRate, resRate } from './taxes';
import { residentialTaxRate } from './wages';
import { airportIn } from './airport';
import { PASSENGER_SITES } from './tourism';
import { tradeNets } from './chains';
import { collectProblems, summarizeProblems, explainDemand, jobsTip, type Problem } from './inspect';
import { industryDialog, paintIndustry, type IndustryInput } from './industryui';
import { serviceDialog, paintServices } from './serviceui';
import { peopleDialog, paintPeople, openPeople } from './peopleui';
import { ledgerDialog, paintLedger, openLedger, focusTreasury } from './ledgerui';
import { creditLimit } from './loans';
import { FUNDING_KEYS, FESTIVAL_FUND, fundingOf, fundingExpenseLabel } from './funding';
import { industryRows, tradeByChain } from './industry';
import { cashForecast } from './ledger';
import { cycle, type Spot } from './blockers';
import { formatTrends } from './trends';
import { MILESTONES, TUTORIAL, UNLOCK_LABEL, counts } from './progress';
import { DEFAULT_CITY_NAME, cityShown } from './goals';
import { dueHints, hintReady, type Hint, type HintPace } from './hints';
import { FESTIVALS, FESTIVAL_DAYS, festivalChip, festivalOn, liveliness, nextFestival } from './festivals';
import type { Tool, Layer } from './tools';
import type { Facility, Edit, EditResult } from './edits';
import type { Sound } from './audio';
import type { Snapshot } from './simhost';
import { Notices, NOTICE_MS, type Notice } from './notices';

type HudState={
 city:City;sim:SimState;analysis:AnalysisView|null;tool:Tool;camera:Camera;cityVersion:number;
 selectedId:number|null;selectedStreet:{at:number;axis:'x'|'y'}|null;
 speed:number;lastSpeed:number;stress:boolean;expandView:boolean;photo:boolean;celebrating:boolean;eventOpen:boolean;
};
type HudActions={
 sound:Pick<Sound,'error'|'click'|'coin'>;edit:(edit:Edit)=>EditResult;autoSave:()=>void;
 updateInstallmentOption:()=>void;renderLines:()=>void;placeBuildingCard:()=>void;
 closeDrawers:()=>void;reopenSoftEvent:()=>void;locate:(spot:Spot,what:string)=>void;party:()=>void;
 selectTool:(tool:Tool)=>void;selectService:(kind:Facility)=>void;clearServicePreview:()=>void;
 setLayer:(layer:Layer,announce:boolean)=>void;setExpandView:(on:boolean)=>void;
};
export function readSeenHints(read:()=>string|null):Set<string>{
 try{const raw=read(),a=raw?JSON.parse(raw):[];return new Set(Array.isArray(a)?a.filter((x):x is string=>typeof x==='string'):[]);}catch{return new Set();}
}
export const kilo=(v:number)=>v>=1000?`${(v/1000).toFixed(v>=10000?0:1)}k`:String(v);
export class HudNumbers {
 fromPop=0;fromMoney=0;at=0;ms=500;
 constructor(private now=()=>performance.now()){}
 private fraction(now:number){const t=Math.min(1,(now-this.at)/this.ms);return t>=1?1:1-(1-t)**3;}
 population(sim:Pick<SimState,'pop'>,now=this.now()){return Math.round(this.fromPop+(sim.pop-this.fromPop)*this.fraction(now));}
 money(sim:Pick<SimState,'money'>,now=this.now()){return this.fromMoney+(sim.money-this.fromMoney)*this.fraction(now);}
 snapshot(previous:Pick<SimState,'pop'|'money'>,next:{sim:Pick<SimState,'pop'|'money'>;events:{days:number};dayMs:number},now:number){
  if(next.events.days){this.fromPop=this.population(previous);this.fromMoney=this.money(previous);this.at=now;this.ms=Math.min(Math.max(next.dayMs,250),1000);}
  else{this.fromPop=next.sim.pop;this.fromMoney=next.sim.money;}
 }
 reset(sim:Pick<SimState,'pop'|'money'>){this.fromPop=sim.pop;this.fromMoney=sim.money;}
}
export const lowFoodDays=(previous:number,days:number,food:SimState['food'])=>days?(food.need>0&&food.sold<food.need*.9?previous+days:0):previous;

export function alertMarkup(sim:SimState,problems:Problem[],eventOpen:boolean){
 const sum=summarizeProblems(problems);
 const ne=sim.pendingEvent&&!eventOpen?sim.pendingEvent:'';
 const bits:string[]=[];
 if(sim.yearReport&&sim.yearSeen!==sim.yearReport.day){
  bits.push(zh('<button type="button" class="chip" data-alert="yearbook">✧ 年度小结，写好了</button>'));
  bits.push(zh('<button type="button" class="chip" data-alert="yearDismiss" aria-label="收起年度小结提醒">✕</button>'));
 }
 if(!sim.free&&sim.austerity.active)bits.push(zh('<button type="button" class="chip bad" data-alert="austerity" title="连续 3 个月底资金为负触发紧缩：停批新建与新贷款、预算上限 100%，月底资金转正自动解除">⚠ 财政紧缩中</button>'));
 if(sum.noUtility)bits.push(`<button type="button" class="chip warn" data-alert="noUtility" title="${zh`点击轮流定位每一处`}">${zh`⚡ ${sum.noUtility} 处无水电`}</button>`);
 if(sum.abandoned)bits.push(`<button type="button" class="chip bad" data-alert="abandoned" title="${zh`点击轮流定位每一处`}">${zh`🏚 ${sum.abandoned} 栋空置`}</button>`);
 const fc=cashForecast(sim);
 if(!fc.free&&(fc.alreadyOut||fc.depletionMonths!==null)){
  const t=fc.alreadyOut?zh('资金已见底'):zh`预计 ${fc.depletionMonths} 个月后（${fc.depletionMonthLabel}）资金见底`;
  bits.push(`<button type="button" class="chip bad" data-alert="cash" title="${zh`点击打开财政账本`}">${t}</button>`);
 }
 if(ne)bits.push(zh(`<button type="button" class="chip warn" data-alert="event" title="有一件城市小事等你决定，点击处理">✧ 城市小事待处理</button>`));
 return bits.join('');
}
export function tutorialStep(city:City,sim:SimState){
 const k=counts(city);let at=sim.tutorial;if(at<0)return at;
 while(at<TUTORIAL.length&&TUTORIAL[at].done(k,sim))at++;
 return at;
}

export function Hud(markers:Graphics,state:()=>HudState,actions:HudActions){
 const $=<T extends HTMLElement=HTMLElement>(s:string)=>document.querySelector<T>(s)!;
 const {sound,edit,updateInstallmentOption,renderLines,placeBuildingCard,closeDrawers,reopenSoftEvent,locate,selectTool,selectService,clearServicePreview,setLayer,setExpandView}=actions;
 const saves={autoSave:actions.autoSave};
 const party=(_size:'small')=>actions.party();
 const numbers=new HudNumbers();
 // Notices sit under the top-right buttons, above the alerts, and fade out 5 s after the latest one; once faded they collapse.
 // Action notices come first: notices.ts.
 let toastTimer=0;const notices=new Notices();
 const hideToast=(t:HTMLElement)=>{t.classList.remove('show');toastTimer=window.setTimeout(()=>{t.hidden=true;},600);};
 const show=(s:string)=>{const t=$('#toast');clearTimeout(toastTimer);t.textContent=s;if(!s){hideToast(t);return;}t.hidden=false;void t.offsetWidth;t.classList.add('show');
  toastTimer=window.setTimeout(()=>{const next=notices.expire(performance.now());if(next)show(next);else hideToast(t);},NOTICE_MS);};
 const status=(s:string,kind:Notice='action')=>{const shown=notices.post(s,kind,performance.now());if(shown!==null)show(shown);};
 const dismissStatus=(s:string)=>{if($('#toast').textContent===s)show(notices.expire(performance.now())??'');};
 const fail=(s:string)=>{status(s);sound.error();};
 // Population and money ease between simulation ticks; written every frame, touched only when the text changes.
 let hudText='';
 function hudFrame(){const {sim}=state();const p=numbers.population(sim),m=numbers.money(sim),t=`${p}|${Math.round(m)}|${sim.free}`;if(t===hudText)return;hudText=t;
  $('#pop').textContent=p.toLocaleString(LOCALE);$('#money').textContent=sim.free?zh('不限'):yuan(m);$('#money').classList.toggle('negative',!sim.free&&m<0);}
 // The industry panel's input (#103 step 5): today's balance per network when the worker has sent one, else the saved totals.
 function industryInput():IndustryInput{const {sim,analysis}=state();return {food:{bal:analysis?.food,stats:sim.food},daily:{bal:analysis?.daily,stats:sim.daily},appl:{bal:analysis?.appl,stats:sim.appl}};}
 // Finance drawer, below the city's own books (#103 step 5): last month's wages and the tax on them, and trade by commodity.
 // Shops and workshops pay for imports and keep export income themselves, so these rows are a record, not city money.
 function ledgerMore(){const {sim,analysis}=state();
  const L=sim.ledger,rows=tradeByChain(industryInput(),analysis?{appl:analysis.trade.exports-tradeNets(analysis).exports}:undefined),u=(v:number)=>Math.round(v).toLocaleString(LOCALE);
  const wage=sim.day>=30&&L.wages?`<em class="ledger-h">${zh`居民的钱 · 上月`}</em><span>${zh`工资总额`}</span><b>${yuan(L.wages)}</b><span>${zh`其中按收入交的税`}</span><b>${yuan(L.taxR)}</b>`:'';
  const trade=rows.some(r=>r.unitsIn+r.unitsOut>=.5)?`<em class="ledger-h">${zh`进出口 · 今天（店铺和工坊自己付）`}</em>${rows.map(r=>`<span>${zh`${r.name} · 进 ${u(r.unitsIn)} / 出 ${u(r.unitsOut)}`}</span><b>−${yuan(Math.round(r.imports))} / +${yuan(Math.round(r.exports))}</b>`).join('')}${sim.day>=30&&L.wages?`<span>${zh`上月合计`}</span><b>−${yuan(L.imports)} / +${yuan(L.exports)}</b>`:''}`:zh('<em class="ledger-h">进出口</em><span>今天没有进出口</span><b>—</b>');
  const finance=`${L.installments?`<span>${zh`工程分期`}</span><b>−${yuan(L.installments)}</b>`:''}${L.reserveInterest?`<span>${zh`储备金利息`}</span><b>+${yuan(L.reserveInterest)}</b>`:''}`;
  return finance+wage+trade;
 }
 function updateHud(){const {city,sim,analysis,tool,selectedId,selectedStreet}=state();
  $('#mood').textContent=sim.pop?`${Math.round(sim.happiness*100)}%`:'—';
  $('#commute').textContent=sim.commute?zh`${Math.round(sim.commute)}分`:'—';
  for(const k of ['r','c','i'] as const){$<HTMLInputElement>(`[data-tax="${k}"]`).value=String(sim.taxes[k]);$(`#tax-${k}`).textContent=k==='r'?zh`${sim.taxes[k]} 点`:`${sim.taxes[k]}%`;}
  for(const t of RES_TAX_KEYS){const v=resRate(sim.taxes,t);$<HTMLInputElement>(`[data-tax-res="${t}"]`).value=String(v);$(`#tax-res-${t}`).textContent=residentialTaxRate(sim.taxes,t).toLocaleString(LOCALE,{style:'percent',maximumFractionDigits:2});}
  for(const k of IND_TAX_KEYS){const v=indRate(sim.taxes,k);$<HTMLInputElement>(`[data-tax-ind="${k}"]`).value=String(v);$(`#tax-ind-${k}`).textContent=`${v}%`;}
  $('#tax-split-r-note').textContent=sim.taxes.res?zh('（已细分）'):'';$('#tax-split-i-note').textContent=sim.taxes.ind?zh('（已细分）'):'';
  const maxBudgetPct=!sim.free&&sim.austerity.active?100:150;
  for(const k of SERVICE_KINDS){const v=Math.min(Math.round(serviceBudget(sim,k)*100),maxBudgetPct);const inp=$<HTMLInputElement>(`[data-budget="${k}"]`);inp.max=String(maxBudgetPct);inp.value=String(v);$(`#budget-${k}`).textContent=`${v}%`;}
  $('#tourists').textContent=sim.tourists?`${zh('岗位')}\n${zh`游客 ${sim.tourists}`}`:zh('岗位');
  $('#tourists').title=sim.tourists?airportIn(city)?zh`含机场客运 · 运力上限 ${PASSENGER_SITES.airport.cap} 人/天（实际受景点吸引力限制）`:zh('每天来城里逛逛的旅客'):'';
  const funding=fundingOf(sim);
  for(const k of FUNDING_KEYS){const sel=$<HTMLSelectElement>(`[data-funding="${k}"]`);sel.value=funding[k];sel.disabled=sim.austerity.active;}
  $('#funding-status').hidden=!sim.austerity.active;
  const touristIncome=sim.day>=30?(sim.history.at(-1)?.detail?.touristTax??0):(sim.touristTax??0);
  const L=sim.ledger;$('#ledger').innerHTML=(sim.day<30?zh('<em class="ledger-h">第一个月结束后显示账目</em>'):`${L.wages?`<span>${zh`住宅税（按收入）`}</span><b>+${yuan(L.taxR)}</b><span>${zh`商业和工业税`}</span><b>+${yuan(L.tax-L.taxR-touristIncome)}</b>`:`<span>${zh`税收`}</span><b>+${yuan(L.tax-touristIncome)}</b>`}<span>${zh`道路维护`}</span><b>−${yuan(L.roads)}</b><span>${zh`公共设施`}</span><b>−${yuan(L.services)}</b><span>${zh`绿化养护`}</span><b>−${yuan(L.trees)}</b>${!L.wages&&L.exports?`<span>${zh`食品出口`}</span><b>+${yuan(L.exports)}</b>`:''}${!L.wages&&L.imports?`<span>${zh`食品进口`}</span><b>−${yuan(L.imports)}</b>`:''}${L.fares?`<span>${zh`公交车费`}</span><b>+${yuan(L.fares)}</b>`:''}${L.transit?`<span>${zh`公交运营`}</span><b>−${yuan(L.transit)}</b>`:''}${L.loanInterest?`<span>${zh`贷款利息`}</span><b>−${yuan(L.loanInterest)}</b>`:''}${L.loanRepay?`<span>${zh`贷款本金`}</span><b>−${yuan(L.loanRepay)}</b>`:''}`)+`<span>${zh`游客消费`}</span><b>+${yuan(touristIncome)}</b>`+ledgerMore();
  const tBox=$('#treasury-box');tBox.hidden=Boolean(sim.free);
  if (sim.day>=30 && L.funding) $('#ledger').insertAdjacentHTML('beforeend', FUNDING_KEYS.filter(k=>L.funding![k]>0).map(k=>`<span>${fundingExpenseLabel(k)}</span><b>−${yuan(L.funding![k])}</b>`).join(''));
  if(!sim.free)$('#treasury-sum').textContent=zh`授信 ${yuan(creditLimit(sim))} · 在贷 ${sim.loans.length} 笔${sim.austerity.active?zh(' · 紧缩中'):''}`;
  $('#installment-plans').hidden=!!sim.free||!sim.installments.length;
  const plans=$('#installment-list');plans.replaceChildren(...sim.installments.map(p=>{const li=document.createElement('li');li.textContent=zh`${p.label} · 余 ${p.monthsLeft} 个月 · ${yuan(p.remaining)}`;return li;}));
  updateInstallmentOption();
  hudFrame();
  {const on=sim.lines.length>0,all=analysis?.traffic.commuters??0,riders=analysis?.traffic.transit.residentRiders??0,pct=all?Math.round(100*riders/all):0,xf=analysis?.traffic.transit.transfers??0,trams=sim.lines.filter(l=>l.mode==='tram').length,t=on?zh`公共交通 · 今日 ${riders} 人乘公共交通上班，占通勤 ${pct}%${xf?zh`，其中 ${xf} 人换乘一次`:''}，${sim.lines.length} 条线路${trams?zh`（电车 ${trams} 条）`:''}。点击看公共交通`:zh('公共交通 · 还没有线路（小镇解锁，用「公交」工具建站连线）。点击看公共交通');$('#bus').textContent=on?`${pct}%`:'—';$('#rail-bus .info-tip').textContent=t;$('#rail-bus').setAttribute('aria-label',t);}
  if(tool==='transit')renderLines();
  $('#date').textContent=dateLabel(sim.day);paintFestChip();$('#jobs').textContent=sim.jobs.toLocaleString(LOCALE);
  // #53: residents arrive from outside over roads that reach the map edge.
  $('.city-pop').title=analysis&&!analysis.gates?zh('没有道路通往地图边缘：城外的人搬不进来'):zh`今日从城外迁入 ${sim.movedIn} 人`;
  {const t=jobsTip(sim.pop,analysis?.traffic.employment);$('#rail-jobs .info-tip').textContent=t;$('#rail-jobs').setAttribute('aria-label',t);}
  // #53: food residents got / food they need, per day; the tip breaks it down.
  {const f=sim.food,rows=industryRows(industryInput()),bad=rows.filter(r=>r.short&&r.short!=='out');$('#food').textContent=f.need?`${kilo(Math.round(f.sold))}/${kilo(Math.round(f.need))}`:'—';$('#rail-food').classList.toggle('warn',bad.length>0);
   // The rail entry opens the flow diagram; detailed bottleneck reasons belong to its stations.
   const more=rows.filter(r=>r.want>=1).map(r=>zh`${r.name}买到 ${Math.round(r.fed*100)}%`).join(LIST);
   const t=f.need?zh`产业 · ${more}。点击看产业面板`:zh('产业 · 还没有居民。点击看产业面板');$('#rail-food .info-tip').textContent=t;$('#rail-food').setAttribute('aria-label',t);
   if(industryDialog().open)paintIndustry(sim.monthStats);}
  const u=analysis?.utility;$('#power').textContent=u?`${kilo(u.demand)}/${kilo(u.capacity)}`:'—';$('#rail-power').classList.toggle('warn',!!u&&u.demand>u.capacity);
  if(serviceDialog().open)paintServices(sim);
  if(peopleDialog().open)paintPeople(city,sim,analysis,{id:selectedId,street:selectedStreet});
  if(ledgerDialog().open)paintLedger(city,sim,analysis);
  [sim.demand.r,sim.demand.c,sim.demand.i].forEach((v,i)=>{const e=$(`#d${i}`);e.style.width=`${Math.abs(v)*50}%`;e.style.left=v>=0?'50%':`${50-Math.abs(v)*50}%`;e.classList.toggle('neg',v<0);});
  const m=MILESTONES[sim.milestone],next=MILESTONES[sim.milestone+1];
  $('#ms-name').textContent=m.name;$('.city-box').title=`${cityShown(sim.cityName)} · ${m.line}`;const nameEl=$('#city-name') as HTMLInputElement;if(nameEl && document.activeElement!==nameEl)nameEl.value=sim.cityName===DEFAULT_CITY_NAME?'':cityShown(sim.cityName);
  $('#ms-fill').style.width=next?`${Math.min(100,(sim.pop-m.pop)/(next.pop-m.pop)*100)}%`:'100%';
  $('#ms-count').textContent=next?`→ ${next.pop.toLocaleString(LOCALE)}`:'';$('#ms-next').textContent=next?zh`下一站「${next.name}」`:zh('所有里程碑都达成了');
  $('#ms-next').title=next?.unlocks.length?zh`解锁${next.unlocks.map(u=>UNLOCK_LABEL[u]).join(ENUM)}`:'';
  updateGuide();
 }

 // —— M6 batch 3: alerts, problem markers, demand tips, WASD; #28: locating ——
 let problems:Problem[]=[];
 let problemKey='';
 // Where each alert last pointed, so repeated clicks step through every spot; and the spot being shown.
 const cursor=new Map<string,number>();
 let focus:{spot:Spot;at:number}|null=null;
 function step(key:string,n:number,dir:1|-1){const i=cursor.has(key)?cycle(cursor.get(key)!,n,dir):dir===1?0:n-1;cursor.set(key,i);return i;}
 function problemSpot(p:Problem):Spot{return {x:p.x,y:p.y,w:p.w,d:p.d,tx:p.x,ty:p.y,id:p.id,tiles:1};}
 // The next festival beside the date (#82): its countdown, a notice when it is a week away, and what makes it lively.
 let festChipKey='';
 function paintFestChip(){const {city,sim,cityVersion}=state();
  const tier=fundingOf(sim).festival;
  const key=`${sim.day}|${cityVersion}|${sim.festLast.join(',')}|${tier}`;if(key===festChipKey)return;festChipKey=key;
  const c=festivalChip(sim.day),on=festivalOn(sim.day),f=on?.fest??nextFestival(sim.day).fest,i=FESTIVALS.indexOf(f),L=liveliness(city,sim,f.id);
  const last=sim.festLast[i],tip=zh`${f.name}（${f.month} 月 ${f.date} 日起，${FESTIVAL_DAYS} 天）看${f.looks}：${L.parts.map(p=>`${p.label} ${p.have} / ${p.full}`).join(LIST)}。${tier==='none'?'':zh`节日经费：${FESTIVAL_FUND[tier].label}。`}${last?zh`上一次来了 ${last.toLocaleString(LOCALE)} 人。`:zh('还没有办过。')}`;
  const e=$('#fest');e.textContent=c.text;e.classList.toggle('soon',c.soon);e.classList.toggle('on',c.on);e.title=tip;e.setAttribute('aria-label',`${c.text}${STOP}${tip}`);
 }
 let festSaid='';
 function festNotice(day:number){
  const on=festivalOn(day),year=Math.floor(day/360);
  if(on){const k=`on|${year}|${on.fest.id}`;if(festSaid!==k&&on.dayOf===1){festSaid=k;party('small');status(zh`${on.fest.name}开始了。街上挂起了灯笼，路边摆出了屋台。`,'ambient');}return;}
  const nx=nextFestival(day),k=`soon|${Math.floor((day+nx.inDays)/360)}|${nx.fest.id}`;
  if(nx.inDays<=7&&festSaid!==k){festSaid=k;status(zh`再过 ${nx.inDays} 天是${nx.fest.name}。${nx.fest.looks}越多，越热闹。`,'ambient');}
 }
 function updateAlerts(){const {city,sim,analysis,eventOpen}=state();
  problems=collectProblems(city,analysis);
  const key=alertMarkup(sim,problems,eventOpen);
  const box=$('#alerts');
  // Rebuilt only when the chips' markup changes (not on every snapshot), so a chip under the pointer stays clickable.
  if(key!==problemKey){
   problemKey=key;
   box.innerHTML=key;
   box.hidden=!key.length;
   box.querySelectorAll<HTMLButtonElement>('[data-alert]').forEach(b=>b.onclick=()=>{const {city,sim,analysis,selectedId,selectedStreet}=state();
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
    locate(problemSpot(p),`${p.label} · ${kind==='noUtility'?zh('没有水电'):zh('空置 / 废弃边缘')}${paren(`${i+1} / ${list.length}`)}`);
   });
  }
  paintProblems();
 }

 // Static markers pan and zoom with the map; redraw them when their list or the camera facing changes.
 // The located spot gets an outline for a few seconds so it can be found even when zoomed out.
 const FOCUS_MS=4000;
 function paintProblems(){const {camera}=state(),iso=project(camera.facing);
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
 function refreshTrends(){const {sim,cityVersion}=state();const h=sim.history,k=`${h.length}|${h[h.length-1]?.day??-1}|${sim.historyFrom}|${cityVersion}|${trendSpan}`;if(k===trendKey)return;trendKey=k;$('#trend-body').innerHTML=formatTrends(sim,trendSpan);}
 // Demand tips: titles refresh on each sim snapshot; an open tip refreshes with them. The tip lives outside the demand box
 // (whose backdrop-filter would clip it) and is placed with position:fixed above the demand box.
 let demandTipFor:HTMLElement|null=null;
 function refreshDemandTips(){const {city,sim}=state();
  const k=census(city),tips=[1,2,3].map(z=>explainDemand(z as 1|2|3,k,sim.taxes,sim.happiness,sim.demand,sim));
  document.querySelectorAll<HTMLElement>('.demand .bar').forEach((el,i)=>{ el.setAttribute('aria-label', tips[i].title); });
  if(demandTipFor)showDemandTip(demandTipFor);
 }
 function showDemandTip(el:HTMLElement){const {city,sim}=state();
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
 function update(){updateAlerts();refreshDemandTips();refreshTrends();}

 // Tutorial & contextual hint card (#77): advance tutorial steps when active; otherwise show at most one due hint with "带我去".
 const HINTS_KEY='dreamcity.hints';
 const seenHints=readSeenHints(()=>localStorage.getItem(HINTS_KEY));
 const saveSeenHints=()=>{try{localStorage.setItem(HINTS_KEY,JSON.stringify([...seenHints]));}catch{}};
 let inDemo=true,foodLowDays=0,activeHint:Hint|null=null,hintPace:HintPace={loadedAt:performance.now(),closedDay:null,closedAt:null};
 function updateGuide(){guideStep();placeBuildingCard();}
 function guideStep(){const {city,sim,analysis,speed,lastSpeed,stress,expandView,photo,celebrating}=state();
  const card=$('#guide'),actions=$('#guide-actions'),skip=$('#guide-skip');
  document.querySelectorAll('.guide-pulse').forEach(e=>e.classList.remove('guide-pulse'));
  if(sim.tutorial>=0&&sim.tutorial<TUTORIAL.length){
   activeHint=null;actions.hidden=true;skip.textContent=zh('跳过');skip.setAttribute('aria-label',zh('跳过引导'));
   const at=tutorialStep(city,sim);
   if(at!==sim.tutorial){sound.coin();edit({t:'tutorial',step:at<TUTORIAL.length?at:-1});}
   if(at>=TUTORIAL.length){card.hidden=true;status(zh('引导完成。剩下的，就按你喜欢的样子慢慢建吧。'));return;}
   const t=TUTORIAL[sim.tutorial];card.hidden=false;
   $('#guide-step').textContent=zh`新手引导 ${sim.tutorial+1} / ${TUTORIAL.length}`;$('#guide-title').textContent=t.title;$('#guide-body').textContent=t.body;
   if(t.tool!=='select')document.querySelector(`[data-tool="${t.tool}"]`)?.classList.add('guide-pulse');
   if(t.service)document.querySelector(`[data-service="${t.service}"]`)?.classList.add('guide-pulse');
   if(t.waitForTime&&!speed)document.querySelector(`[data-speed="${lastSpeed}"]`)?.classList.add('guide-pulse');
   return;
  }
  const suppressed=inDemo||stress||photo||celebrating||expandView||!!sim.pendingEvent||document.querySelector('dialog[open]')!==null;
  const due=dueHints({city,sim,analysis,seen:seenHints,foodLowDays,demo:inDemo});
  const active=activeHint;
  if(active&&!due.some(h=>h.id===active.id)){hintPace.closedDay=sim.day;hintPace.closedAt=performance.now();activeHint=null;}
  let next:Hint|null=null;
  if(!suppressed){
   const keep=activeHint;
   if(keep)next=keep;
   else if(hintReady(hintPace,sim.day,performance.now()))next=due[0]??null;
   activeHint=next;
  }
  if(!next){card.hidden=true;actions.hidden=true;return;}
  card.hidden=false;actions.hidden=false;skip.textContent=zh('知道了');skip.setAttribute('aria-label',zh('知道了，不再提示这条'));
  $('#guide-step').textContent=zh('城市提示');$('#guide-title').textContent=next.title;$('#guide-body').textContent=next.body;$('#guide-go').textContent=`${next.goLabel} ›`;
  if(next.target.tool&&next.target.tool!=='select')document.querySelector(`[data-tool="${next.target.tool}"]`)?.classList.add('guide-pulse');
  if(next.target.service)document.querySelector(`[data-service="${next.target.service}"]`)?.classList.add('guide-pulse');
  if(next.target.layer&&next.target.layer!=='none')document.querySelector(`.info-btn[data-info="layer:${next.target.layer}"]`)?.classList.add('guide-pulse');
 }


 function bindTrends(){document.querySelectorAll<HTMLButtonElement>('[data-trend-span]').forEach(b=>b.onclick=()=>{
  sound.click();
  trendSpan=Number(b.dataset.trendSpan)===36?36:12;
  document.querySelectorAll<HTMLButtonElement>('[data-trend-span]').forEach(x=>x.setAttribute('aria-pressed',x.dataset.trendSpan===String(trendSpan)?'true':'false'));
  refreshTrends();
 });

 }
 function bindDemandTips(){document.querySelectorAll<HTMLElement>('.demand .bar').forEach(el=>{
  el.addEventListener('pointerenter',()=>showDemandTip(el));
  el.addEventListener('pointerleave',()=>hideDemandTip());
  // The bars only explain on hover; a click must not leave keyboard focus (and its ring) behind.
  el.addEventListener('pointerdown',e=>e.preventDefault());
  el.addEventListener('focus',()=>showDemandTip(el));
  el.addEventListener('blur',()=>hideDemandTip());
 });
 }
 function bindGuide(){$('#guide-skip').onclick=()=>{const {sim}=state();if(sim.tutorial>=0&&sim.tutorial<TUTORIAL.length){edit({t:'tutorial',step:-1});updateGuide();status(zh('已跳过引导。随时可以在顶栏「设置」里重新打开。'));return;}if(activeHint){seenHints.add(activeHint.id);saveSeenHints();updateGuide();}};
 $('#guide-go').onclick=()=>{const h=activeHint;if(!h)return;seenHints.add(h.id);saveSeenHints();const t=h.target;if(t.tool)selectTool(t.tool);if(t.service)selectService(t.service);if(t.layer&&t.layer!=='none'){clearServicePreview();setLayer(t.layer,true);}if(t.expand)setExpandView(true);if(t.spot)locate(t.spot,t.what);else status(zh`已打开：${t.what}`);updateGuide();};
 $('#guide-again').onclick=()=>{const {sim}=state();if(sim.tutorial>=0)return;edit({t:'tutorial',step:0});updateGuide();status(zh('新手引导已打开，已完成的步骤会自动跳过。'));};
 $('#hints-again').onclick=()=>{seenHints.clear();saveSeenHints();hintPace.closedDay=null;hintPace.closedAt=null;updateGuide();status(zh('已重置城市提示：接下来遇到相关情况会重新提醒。'));};
 }
 return {status,dismissStatus,fail,updateHud,hudFrame,update,updateGuide,updateAlerts,paintProblems,industryInput,festNotice,
  bindTrends,bindDemandTips,bindGuide,
  snapshot:(s:Snapshot,now:number)=>numbers.snapshot(state().sim,s,now),
  foodDays:(days:number)=>{foodLowDays=lowFoodDays(foodLowDays,days,state().sim.food);},
  reset:()=>{foodLowDays=0;activeHint=null;hintPace={loadedAt:performance.now(),closedDay:null,closedAt:null};focus=null;cursor.clear();numbers.reset(state().sim);},
  focus:(spot:Spot)=>{focus={spot,at:performance.now()};},
  setDemo:(demo:boolean)=>{inDemo=demo;},
  snapMoney:()=>{numbers.fromMoney=state().sim.money;},
  get numberDuration(){return numbers.ms;},
  hints:()=>{const {city,sim,analysis}=state();return {active:activeHint?.id??null,seen:[...seenHints],inDemo,foodLowDays,due:dueHints({city,sim,analysis,seen:seenHints,foodLowDays,demo:inDemo}).map(h=>h.id),pace:{...hintPace}};}
 };
}
