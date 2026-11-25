/** 'action' answers what the player did or must see now; 'ambient' is city news (seasons, festivals) that may wait. */
export type Notice='action'|'ambient';
export const NOTICE_MS=5000,NOTICE_HOLD_MS=12000;

/** Which line the single toast shows: an ambient notice never covers an action notice still on screen. It waits for that
 * one to fade and is dropped when it has grown stale or another action notice comes first. */
export class Notices{
 private actionUntil=0;
 private held:{text:string;at:number}|null=null;
 /** The text to show now, or null when it waits behind an action notice. */
 post(text:string,kind:Notice,now:number):string|null{
  if(kind==='ambient'){if(text&&now<this.actionUntil){this.held={text,at:now};return null;}}
  else{this.held=null;this.actionUntil=text?now+NOTICE_MS:0;}
  return text;
 }
 /** The shown notice faded: the held ambient notice takes its turn while still fresh. */
 expire(now:number):string|null{
  const h=this.held;this.held=null;this.actionUntil=0;
  return h&&now-h.at<NOTICE_HOLD_MS?h.text:null;
 }
}
