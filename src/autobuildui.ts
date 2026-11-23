import { zh } from './i18n';
import { autoStep } from './autobuild';
import type { City } from './core';
import type { SimState } from './sim';
import type { Edit, EditResult } from './edits';
import type { EditAck } from './confirm';

export function AutoBuildUI(view:()=>{city:City;sim:SimState;speed:number;seq:number}, edit:(e:Edit)=>EditResult) {
 const button=document.querySelector<HTMLButtonElement>('#auto-build')!, note=document.querySelector<HTMLElement>('#auto-build-note')!;
 let on=false, day=-1;
 const pending=new Set<number>();
 function paint(){button.textContent=on?zh('停止自动建设'):zh('自动建设');button.setAttribute('aria-pressed',String(on));}
 button.onclick=()=>{on=!on;day=view().sim.day;note.textContent='';paint();};
 return {
  stop(){on=false;note.textContent='';pending.clear();paint();},
  ack(a:EditAck){if(!pending.delete(a.seq))return a;note.textContent=a.result.ok?'':a.result.msg??zh('暂时无法建设');return {...a,undo:undefined};},
  tick(){const v=view();if(!on || !v.speed || v.sim.day===day)return;day=v.sim.day;
   const next=autoStep(v.city,v.sim);if('pause' in next){note.textContent=next.pause;return;}
   note.textContent='';edit(next.edit);pending.add(view().seq);
  }
 };
}
