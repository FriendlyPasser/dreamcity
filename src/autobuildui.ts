import { zh, COLON } from './i18n';
import { autoStep, AUTO_BUILD_STRATEGIES } from './autobuild';
import type { City } from './core';
import type { AnalysisView, SimState } from './sim';
import type { Edit, EditResult } from './edits';
import type { EditAck } from './confirm';

export function AutoBuildUI(view:()=>{city:City;sim:SimState;speed:number;seq:number;analysis?:AnalysisView|null}, edit:(e:Edit)=>EditResult, onStart?:()=>void) {
 const button=document.querySelector<HTMLButtonElement>('#auto-build')!, note=document.querySelector<HTMLButtonElement>('#auto-build-note')!;
 const picker=document.querySelector<HTMLSelectElement>('#auto-build-strategy')!, strategyKey='dreamcity.autoBuildStrategy';
 const stored=localStorage.getItem(strategyKey);
 let strategy=AUTO_BUILD_STRATEGIES.find(value=>value===stored)??'standard';
 picker.value=strategy;
 picker.onchange=()=>{
  strategy=AUTO_BUILD_STRATEGIES.find(value=>value===picker.value)??'standard';
  localStorage.setItem(strategyKey,strategy);
 };
 let on=false, day=-1;
 let label='',detail='',expanded=false;
 const pending=new Set<number>();
 function paintNote(){
  note.textContent=expanded?detail:label;note.title=detail;note.hidden=!label;
  note.setAttribute('aria-label',expanded || label===detail?detail:label?`${label}${COLON}${detail}`:'');note.setAttribute('aria-expanded',String(expanded));
 }
 function explain(nextLabel='',nextDetail=nextLabel){
  if(nextLabel!==label || nextDetail!==detail)expanded=false;
  label=nextLabel;detail=nextDetail;paintNote();
 }
 note.onclick=()=>{if(label){expanded=!expanded;paintNote();}};
 note.onkeydown=note.onkeyup=e=>{if(e.code==='Space')e.stopPropagation();};
 function paint(){button.textContent=on?zh('停止自动建设'):zh('自动建设');button.setAttribute('aria-pressed',String(on));}
 button.onclick=()=>{on=!on;day=view().sim.day;explain();paint();if(on)onStart?.();};
 return {
  stop(){on=false;explain();pending.clear();paint();},
  ack(a:EditAck){if(!pending.delete(a.seq))return a;explain(a.result.ok?'':zh('建设受阻'),a.result.ok?'':a.result.msg??zh('暂时无法建设，请在下一天重试。'));return {...a,undo:undefined};},
  tick(){const v=view();if(!on || !v.speed || v.sim.day===day)return;day=v.sim.day;
   const next=autoStep(v.city,v.sim,strategy,v.analysis??undefined);if('pause' in next){explain(zh(next.pause),next.detail);return;}
   explain();edit(next.edit);pending.add(view().seq);
  }
 };
}
