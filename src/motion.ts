// Panel motion that CSS alone can't do (#278): the building card's pop origin, the tool panel's height and the card's
// numbers easing to their new values. Durations and easing come from the --dur-* / --ease-* variables in style.css,
// which reduced motion sets to 0, so every helper here falls back to an instant change.

export type MotionDuration = 'fast'|'mid'|'slow'|'exit';

function rootVar(name:string){return getComputedStyle(document.documentElement).getPropertyValue(name).trim();}
export function motionMs(d:MotionDuration){const v=rootVar(`--dur-${d}`),n=parseFloat(v);return !Number.isFinite(n)?0:v.endsWith('ms')?n:n*1000;}
const easeOut=()=>rootVar('--ease-out')||'ease-out';

const NUMBER=/-?\d[\d,]*(?:\.\d+)?/g;
/** Text between two readings, or null when they are not the same sentence with different numbers. */
export function lerpNumbers(from:string,to:string,t:number):string|null{
 if(from===to)return null;
 const a=from.match(NUMBER),b=to.match(NUMBER);
 if(!a||!b||a.length!==b.length||from.replace(NUMBER,'#')!==to.replace(NUMBER,'#'))return null;
 let i=0;
 return to.replace(NUMBER,tok=>{
  const x=Number(a[i++].replace(/,/g,'')),y=Number(tok.replace(/,/g,'')),digits=tok.split('.')[1]?.length??0;
  const v=x+(y-x)*t;
  return tok.includes(',')?v.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits}):v.toFixed(digits);
 });
}

// A reading is keyed by its child-index path from the card root, so a re-rendered card lines up with the old one.
type Reading={text?:string;width?:string;value?:number};
export type CardReadings=Map<string,Reading>;
function pathOf(el:Element,root:Element){const p:number[]=[];for(let n:Element|null=el;n&&n!==root;n=n.parentElement)p.push(n.parentElement?Array.prototype.indexOf.call(n.parentElement.children,n):0);return p.reverse().join('.');}
function textOf(b:Element){return Array.from(b.childNodes).filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.nodeValue).join('\u0000');}

export function readCard(root:Element):CardReadings{
 const r:CardReadings=new Map();
 for(const b of Array.from(root.querySelectorAll('b')))r.set(pathOf(b,root),{text:textOf(b)});
 for(const i of Array.from(root.querySelectorAll<HTMLElement>('.meter>i')))r.set(pathOf(i,root),{width:i.style.width});
 for(const p of Array.from(root.querySelectorAll('progress')))r.set(pathOf(p,root),{value:p.value});
 return r;
}

const running=new WeakMap<Element,number>();
/** Eases a freshly re-rendered card from its previous readings; any later call or re-render just replaces it. */
export function easeCard(root:Element,before:CardReadings){
 cancelAnimationFrame(running.get(root)??0);
 const ms=motionMs('slow');if(!ms)return;
 const steps:((t:number)=>void)[]=[];
 for(const b of Array.from(root.querySelectorAll('b'))){
  const old=before.get(pathOf(b,root))?.text;if(old===undefined)continue;
  const nodes=Array.from(b.childNodes).filter(n=>n.nodeType===Node.TEXT_NODE),olds=old.split('\u0000');
  if(olds.length!==nodes.length)continue;
  nodes.forEach((n,k)=>{const to=n.nodeValue??'';if(lerpNumbers(olds[k],to,0)===null)return;steps.push(t=>{n.nodeValue=t>=1?to:lerpNumbers(olds[k],to,t);});});
 }
 for(const p of Array.from(root.querySelectorAll('progress'))){const old=before.get(pathOf(p,root))?.value,to=p.value;if(old===undefined||old===to)continue;steps.push(t=>{p.value=old+(to-old)*t;});}
 for(const i of Array.from(root.querySelectorAll<HTMLElement>('.meter>i'))){
  const old=before.get(pathOf(i,root))?.width,to=i.style.width;if(!old||old===to)continue;
  i.style.transition='none';i.style.width=old;void i.offsetWidth;i.style.transition='';i.style.width=to;
 }
 if(!steps.length)return;
 const start=performance.now();
 const frame=(now:number)=>{const t=Math.min(1,(now-start)/ms),e=1-(1-t)**3;for(const s of steps)s(t>=1?1:e);if(t<1)running.set(root,requestAnimationFrame(frame));else running.delete(root);};
 frame(start);
}

// Where the player last pressed; a key press clears it, so keyboard and gamepad picks grow the card from its corner.
let pointer:{x:number;y:number}|null=null;
export function trackPointer(){
 window.addEventListener('pointerdown',e=>{pointer={x:e.clientX,y:e.clientY};},{capture:true,passive:true});
 window.addEventListener('keydown',()=>{pointer=null;},{capture:true,passive:true});
}
/** Sets where the building card grows from: the pointer that picked the building, kept near the card. */
export function popFrom(card:HTMLElement,at=pointer){
 if(!at){card.style.removeProperty('--pop-origin');return;}
 const r=card.getBoundingClientRect(),reach=160;
 const x=Math.max(-reach,Math.min(r.width+reach,at.x-r.left)),y=Math.max(-reach,Math.min(r.height+reach,at.y-r.top));
 card.style.setProperty('--pop-origin',`${Math.round(x)}px ${Math.round(y)}px`);
}

/** Runs a content change and eases the panel's height from the old size to the new one. */
export function morphHeight(el:HTMLElement,change:()=>void){
 for(const a of el.getAnimations())if(a.id==='morph-height')a.cancel();
 const from=el.getBoundingClientRect().height;change();const to=el.getBoundingClientRect().height,ms=motionMs('mid');
 if(!ms||Math.abs(from-to)<1)return;
 el.animate([{height:`${from}px`,overflow:'hidden'},{height:`${to}px`,overflow:'hidden'}],{duration:ms,easing:easeOut(),id:'morph-height'});
}

export function fadeIn(el:HTMLElement){const ms=motionMs('mid');if(ms)el.animate([{opacity:0},{opacity:1}],{duration:ms,easing:easeOut()});}
